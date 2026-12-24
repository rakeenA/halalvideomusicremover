"""Clean one file, from start to finish, or leave nothing behind."""

from __future__ import annotations

import math
import os
import shutil
import tempfile
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from . import media
from .errors import Cancelled, FriendlyError
from .overlap import Separator, clean_stream

MAP_SECONDS = 0.5
"""Width of one bar in the music map."""


@dataclass
class Progress:
    fraction: float
    stage: str
    seconds_left: float | None = None


@dataclass
class MusicMap:
    """How loud the original was, and how much was taken out, every half second."""

    step: float = MAP_SECONDS
    original: list[float] = field(default_factory=list)
    removed: list[float] = field(default_factory=list)


@dataclass
class Result:
    source: Path
    output: Path
    duration: float
    seconds_taken: float
    music_map: MusicMap
    notes: list[str]


class _Meter:
    """Collects RMS levels for the music map as audio streams past."""

    def __init__(self, rate: int) -> None:
        self.size = int(rate * MAP_SECONDS)
        self.map = MusicMap()
        self._sums = np.zeros(2)
        self._count = 0

    def add(self, original: np.ndarray, cleaned: np.ndarray) -> None:
        power = np.stack([(original**2).mean(axis=0), ((original - cleaned) ** 2).mean(axis=0)])
        start = 0
        while start < power.shape[1]:
            piece = power[:, start : start + self.size - self._count]
            self._sums += piece.sum(axis=1)
            self._count += piece.shape[1]
            start += piece.shape[1]
            if self._count == self.size:
                self.flush()

    def flush(self) -> None:
        if self._count:
            original, removed = np.sqrt(self._sums / self._count)
            self.map.original.append(round(float(original), 5))
            self.map.removed.append(round(float(removed), 5))
            self._sums[:] = 0
            self._count = 0


def free_name(folder: Path, stem: str, suffix: str) -> Path:
    """A name that does not overwrite anything already there."""
    candidate = folder / f"{stem}{suffix}"
    number = 2
    while candidate.exists():
        candidate = folder / f"{stem} ({number}){suffix}"
        number += 1
    return candidate


def _check_folder(folder: Path, info: media.MediaInfo) -> None:
    try:
        folder.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryFile(dir=folder):
            pass
    except OSError as error:
        raise FriendlyError(
            f"Files cannot be saved in “{folder}”. Choose another folder.", str(error)
        ) from error
    needed = info.path.stat().st_size * 1.1 + info.duration * 40_000 + 20_000_000
    if media.free_space(folder) < needed:
        raise FriendlyError(
            f"There is not enough free space. About {math.ceil(needed / 1e6):,} MB is needed."
        )


def clean_file(
    source: Path,
    separator: Separator,
    folder: Path | None = None,
    on_progress: Callable[[Progress], None] = lambda progress: None,
    is_cancelled: Callable[[], bool] = lambda: False,
) -> Result:
    """Write a copy of ``source`` without its music and return where it went.

    The original file is only ever read. The result appears under its final name
    once it is complete and checked, so a half-finished video is never left lying
    around, and any failure is an error rather than a file with music still in it.
    """
    started = time.monotonic()
    info = media.probe(source)
    folder = Path(folder).absolute() if folder else info.path.parent
    _check_folder(folder, info)

    track = info.audio[info.default_audio]
    channels = 1 if track.channels == 1 else 2
    suffix = media.output_suffix(info)
    notes = []
    if track.channels > 2:
        notes.append("Surround sound was mixed down to stereo.")
    if len(info.audio) > 1:
        notes.append(
            f"This file has {len(info.audio)} sound tracks. Only the main one was cleaned and "
            "kept; the others were left out because they may contain music."
        )

    if info.is_video and info.subtitle_codecs and not media.can_copy_subtitles(info, suffix):
        notes.append("The subtitles inside this video could not be kept in the new file.")

    on_progress(Progress(0.0, "Reading the video"))
    work = Path(tempfile.mkdtemp(prefix=".no-music-", dir=folder))
    try:
        # Matroska can hold every codec we write, so it is the neutral middle step.
        sound = work / ("sound.wav" if suffix == ".wav" else "sound.mka")
        meter = _Meter(separator.rate)
        done = 0
        total = info.duration * separator.rate  # 0 if the file does not say, as in browser recordings
        writer = media.AudioWriter(sound, suffix, separator.rate, channels, track.sample_rate)
        separation_started = time.monotonic()
        try:
            for original, cleaned in clean_stream(
                media.read_audio(info, separator.rate, channels), separator
            ):
                if is_cancelled():
                    raise Cancelled
                writer.write(cleaned)
                meter.add(original, cleaned)
                done += original.shape[1]
                fraction = min(done / total, 1.0) if total else 0.0
                elapsed = time.monotonic() - separation_started
                left = elapsed / fraction * (1 - fraction) if fraction else None
                on_progress(Progress(fraction * 0.98, "Removing music", left))
            writer.finish()
        finally:
            writer.close()
        meter.flush()

        if is_cancelled():
            raise Cancelled
        on_progress(Progress(0.98, "Saving"))
        finished = work / f"finished{suffix}"
        media.join(info, sound, finished)
        _check_result(info, finished, done / separator.rate)
        output = free_name(folder, f"{info.path.stem} - no music", suffix)
        os.replace(finished, output)
    finally:
        shutil.rmtree(work, ignore_errors=True)

    on_progress(Progress(1.0, "Done", 0.0))
    return Result(
        source=info.path,
        output=output,
        duration=info.duration,
        seconds_taken=time.monotonic() - started,
        music_map=meter.map,
        notes=notes,
    )


def _check_result(info: media.MediaInfo, finished: Path, sound_seconds: float) -> None:
    """Look at the finished file before calling it done."""
    result = media.probe(finished)
    problems = []
    if len(result.audio) != 1:
        problems.append(f"{len(result.audio)} audio tracks instead of 1")
    if info.is_video and result.video_codec != info.video_codec:
        problems.append(f"video is {result.video_codec}, was {info.video_codec}")
    expected = max(info.duration, sound_seconds) if info.is_video else sound_seconds
    if abs(result.duration - expected) > max(1.0, expected * 0.02):
        problems.append(f"lasts {result.duration:.2f}s, expected {expected:.2f}s")
    if problems:
        raise FriendlyError(
            "The finished video did not pass its check, so it was not kept.", "; ".join(problems)
        )
