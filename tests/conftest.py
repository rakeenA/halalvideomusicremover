"""Small videos made on the spot, so no media files live in the repository.

The "music" here is a steady high tone and the "speech" a warbling low one. That
is enough to follow exactly what the code does with each. How well the real model
separates real music is a different question, answered in ``bench/``.
"""

from __future__ import annotations

import subprocess
from pathlib import Path

import numpy as np
import pytest

from halal_music_remover.media import find_tool

RATE = 44100
VOICE_HZ, MUSIC_HZ = 300, 3000


class ToneSeparator:
    """Stands in for the model: treats everything above 1 kHz as music."""

    rate = RATE

    def __init__(self, segment: int = RATE * 2, overlap: int = RATE // 4) -> None:
        self.segment, self.overlap = segment, overlap
        self.calls = 0

    def keep(self, mix: np.ndarray) -> np.ndarray:
        self.calls += 1
        spectrum = np.fft.rfft(mix, axis=-1)
        spectrum[..., np.fft.rfftfreq(mix.shape[-1], 1 / self.rate) > 1000] = 0
        return np.fft.irfft(spectrum, n=mix.shape[-1], axis=-1).astype(np.float32)


@pytest.fixture
def separator() -> ToneSeparator:
    return ToneSeparator()


def ffmpeg(*args: str) -> None:
    subprocess.run([find_tool("ffmpeg"), "-v", "error", "-nostdin", "-y", *args], check=True)


SPEECH = f"sine=f={VOICE_HZ}:r=48000,tremolo=f=4:d=0.8,volume=6dB"
MUSIC = f"sine=f={MUSIC_HZ}:r=48000"


@pytest.fixture
def make_video(tmp_path: Path):
    def make(
        name: str = "clip.mp4",
        seconds: float = 5,
        speech: bool = True,
        music: bool = True,
        video: bool = True,
        extra: tuple[str, ...] = (),
        folder: Path | None = None,
    ) -> Path:
        target = (folder or tmp_path) / name
        target.parent.mkdir(parents=True, exist_ok=True)
        args: list[str] = []
        if video:
            args += ["-f", "lavfi", "-i", f"testsrc2=s=160x120:r=25:d={seconds}"]
        first = 1 if video else 0
        sounds = [s for s, wanted in ((SPEECH, speech), (MUSIC, music)) if wanted]
        for sound in sounds:
            args += ["-f", "lavfi", "-t", str(seconds), "-i", sound]
        if len(sounds) == 2:
            args += ["-filter_complex", f"[{first}:a][{first + 1}:a]amix=2:normalize=0[a]"]
            args += ["-map", "[a]"]
        elif sounds:
            args += ["-map", f"{first}:a"]
        if video:
            args += ["-map", "0:v", "-pix_fmt", "yuv420p"]
        ffmpeg(*args, *extra, str(target))
        return target

    return make


def decode(path: Path, rate: int = RATE) -> np.ndarray:
    raw = subprocess.run(
        [find_tool("ffmpeg"), "-v", "error", "-i", str(path), "-map", "0:a:0", "-ac", "1",
         "-ar", str(rate), "-f", "f32le", "pipe:1"],
        check=True, capture_output=True,
    ).stdout  # fmt: skip
    return np.frombuffer(raw, "<f4")


def level(samples: np.ndarray, hz: float, rate: int = RATE) -> float:
    """Loudness of one tone in dB, ignoring the first and last tenth of a second."""
    middle = samples[rate // 10 : -rate // 10]
    spectrum = np.abs(np.fft.rfft(middle * np.hanning(len(middle)))) / len(middle) * 4
    centre = round(hz * len(middle) / rate)
    return float(20 * np.log10(spectrum[centre - 40 : centre + 41].max() + 1e-9))


def picture_hash(path: Path) -> str:
    """Fingerprint of the compressed picture, packet for packet."""
    return subprocess.run(
        [find_tool("ffmpeg"), "-v", "error", "-i", str(path), "-map", "0:v:0", "-c", "copy",
         "-f", "streamhash", "-"],
        check=True, capture_output=True, text=True,
    ).stdout.strip()  # fmt: skip
