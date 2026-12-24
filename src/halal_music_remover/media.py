"""Everything that talks to FFmpeg: probing, decoding, encoding and joining.

FFmpeg is only ever allowed to open local files and pipes. A playlist or a
crafted video that points at a web address is refused rather than fetched, which
is what makes "nothing leaves your computer" true and not just a promise.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from .errors import FriendlyError

LOCAL_ONLY = ["-protocol_whitelist", "file,pipe"]

VIDEO_EXTENSIONS = frozenset(
    [
        ".mp4",
        ".m4v",
        ".mov",
        ".mkv",
        ".webm",
        ".avi",
        ".wmv",
        ".flv",
        ".mpg",
        ".mpeg",
        ".ts",
        ".mts",
        ".m2ts",
        ".3gp",
        ".3g2",
        ".ogv",
        ".vob",
    ]
)
AUDIO_EXTENSIONS = frozenset(
    [".mp3", ".m4a", ".aac", ".wav", ".flac", ".ogg", ".oga", ".opus", ".wma", ".aiff", ".aif"]
)
MEDIA_EXTENSIONS = VIDEO_EXTENSIONS | AUDIO_EXTENSIONS

# Video codecs every MP4 player is expected to cope with.
MP4_VIDEO = frozenset({"h264", "hevc", "av1", "vp9", "mpeg4", "mpeg2video", "mpeg1video", "mjpeg"})


def _no_window() -> dict:
    """Stop a console window flashing up for each FFmpeg call on Windows."""
    if sys.platform == "win32":
        return {"creationflags": subprocess.CREATE_NO_WINDOW}
    return {}


def find_tool(name: str) -> str:
    """Path of ``ffmpeg`` or ``ffprobe``: the copy shipped with the app, else PATH."""
    exe = name + (".exe" if sys.platform == "win32" else "")
    bundled = Path(getattr(sys, "_MEIPASS", Path(__file__).parent)) / "bin" / exe
    if bundled.is_file():
        return str(bundled)
    found = shutil.which(name)
    if found:
        return found
    how = {
        "win32": "Open a terminal and run:  winget install Gyan.FFmpeg",
        "darwin": "Open a terminal and run:  brew install ffmpeg",
    }.get(sys.platform, "Install the ffmpeg package with your system's package manager.")
    raise FriendlyError(f"FFmpeg is missing. {how}  Then start the app again.")


@dataclass(frozen=True)
class AudioTrack:
    index: int
    codec: str
    sample_rate: int
    channels: int
    language: str = ""


@dataclass(frozen=True)
class MediaInfo:
    path: Path
    duration: float
    audio: tuple[AudioTrack, ...]
    default_audio: int = 0
    video_codec: str | None = None
    has_cover: bool = False
    subtitle_codecs: tuple[str, ...] = field(default=())

    @property
    def is_video(self) -> bool:
        return self.video_codec is not None


def _tail(text: bytes | str, lines: int = 12) -> str:
    if isinstance(text, bytes):
        text = text.decode("utf-8", "replace")
    return "\n".join(text.strip().splitlines()[-lines:])


def _number(value: object) -> float:
    try:
        number = float(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return 0.0
    return number if number > 0 else 0.0


def probe(path: Path) -> MediaInfo:
    """Read what is inside a file, or explain why it cannot be used."""
    path = Path(path).absolute()
    if not path.is_file():
        raise FriendlyError(f"“{path.name}” could not be found. Was it moved or deleted?")
    if path.stat().st_size == 0:
        raise FriendlyError(f"“{path.name}” is empty.")
    command = [
        find_tool("ffprobe"), "-v", "error", *LOCAL_ONLY,
        "-print_format", "json", "-show_format", "-show_streams", str(path),
    ]  # fmt: skip
    done = subprocess.run(command, capture_output=True, stdin=subprocess.DEVNULL, **_no_window())
    try:
        data = json.loads(done.stdout.decode("utf-8", "replace") or "{}")
    except json.JSONDecodeError:
        data = {}
    streams = data.get("streams") or []
    if done.returncode != 0 or not streams:
        raise FriendlyError(
            f"“{path.name}” could not be opened. It may be damaged, or not a video.",
            _tail(done.stderr),
        )

    audio: list[AudioTrack] = []
    default = None
    video_codec, has_cover, subtitles = None, False, []
    duration = _number((data.get("format") or {}).get("duration"))
    for stream in streams:
        kind, codec = stream.get("codec_type"), stream.get("codec_name") or "unknown"
        disposition = stream.get("disposition") or {}
        duration = max(duration, _number(stream.get("duration")))
        if kind == "video":
            if disposition.get("attached_pic"):
                has_cover = True
            elif video_codec is None:
                video_codec = codec
        elif kind == "subtitle":
            subtitles.append(codec)
        elif kind == "audio" and stream.get("channels"):
            if default is None and disposition.get("default"):
                default = len(audio)
            audio.append(
                AudioTrack(
                    index=stream["index"],
                    codec=codec,
                    sample_rate=int(stream.get("sample_rate") or 44100),
                    channels=int(stream["channels"]),
                    language=(stream.get("tags") or {}).get("language", ""),
                )
            )
    if not audio:
        raise FriendlyError(f"“{path.name}” has no sound, so there is no music to remove.")
    return MediaInfo(
        path=path,
        duration=duration,
        audio=tuple(audio),
        default_audio=default or 0,
        video_codec=video_codec,
        has_cover=has_cover,
        subtitle_codecs=tuple(subtitles),
    )


class _Process:
    """An FFmpeg process whose log goes to a file, so a full pipe can never hang it."""

    def __init__(self, command: list[str], **pipes) -> None:
        self._log = tempfile.TemporaryFile()
        pipes.setdefault("stdin", subprocess.DEVNULL)
        self.popen = subprocess.Popen(command, stderr=self._log, **pipes, **_no_window())

    def log(self) -> str:
        self._log.seek(0)
        return _tail(self._log.read())

    def close(self) -> None:
        for pipe in (self.popen.stdin, self.popen.stdout):
            if pipe:
                try:
                    pipe.close()
                except OSError:
                    pass
        if self.popen.poll() is None:
            self.popen.kill()
        self.popen.wait()
        self._log.close()


def read_audio(info: MediaInfo, rate: int, channels: int, block: int = 1 << 16) -> Iterator[np.ndarray]:
    """Decode the main audio track as float32 blocks shaped ``(channels, samples)``.

    Gaps are filled and the start is lined up with the picture, so the cleaned
    track can be laid back exactly where the old one was.
    """
    track = info.audio[info.default_audio]
    process = _Process(
        [
            find_tool("ffmpeg"), "-v", "error", "-nostdin", *LOCAL_ONLY, "-i", str(info.path),
            "-map", f"0:{track.index}", "-vn", "-sn", "-dn",
            "-af", "aresample=async=1:first_pts=0",
            "-ac", str(channels), "-ar", str(rate), "-f", "f32le", "pipe:1",
        ],
        stdout=subprocess.PIPE,
    )  # fmt: skip
    size = block * channels * 4
    total = 0
    try:
        while data := process.popen.stdout.read(size):
            data = data[: len(data) - len(data) % (channels * 4)]
            samples = np.frombuffer(data, dtype="<f4").reshape(-1, channels).T
            total += samples.shape[1]
            yield np.nan_to_num(samples)
        code = process.popen.wait()
        if total == 0 or code != 0:
            raise FriendlyError(
                f"The sound in “{info.path.name}” could not be read. The file may be damaged.",
                process.log(),
            )
    finally:
        process.close()


# Output extension -> FFmpeg audio settings.
_AUDIO_CODEC = {
    ".webm": ["-c:a", "libopus", "-b:a", "160k"],
    ".opus": ["-c:a", "libopus", "-b:a", "160k"],
    ".ogg": ["-c:a", "libopus", "-b:a", "160k"],
    ".mp3": ["-c:a", "libmp3lame", "-b:a", "256k"],
    ".wav": ["-c:a", "pcm_s16le"],
    ".flac": ["-c:a", "flac", "-sample_fmt", "s32"],
}
_AAC = ["-c:a", "aac", "-b:a", "256k"]


def output_suffix(info: MediaInfo) -> str:
    """The same kind of file as came in, unless that kind would not play well."""
    suffix = info.path.suffix.lower()
    if not info.is_video:
        return suffix if suffix in {".mp3", ".wav", ".flac", ".ogg", ".opus", ".m4a"} else ".m4a"
    if suffix in {".mp4", ".m4v", ".mov", ".mkv", ".webm"}:
        return suffix
    return ".mp4" if info.video_codec in MP4_VIDEO else ".mkv"


class AudioWriter:
    """Encodes float32 blocks into a sound-only file."""

    def __init__(self, target: Path, suffix: str, rate: int, channels: int, output_rate: int) -> None:
        codec = _AUDIO_CODEC.get(suffix, _AAC)
        if "libopus" in codec:
            output_rate = 48000
        elif codec is _AAC or suffix == ".mp3":
            output_rate = output_rate if output_rate in (32000, 44100, 48000) else 44100
        self._process = _Process(
            [
                find_tool("ffmpeg"), "-v", "error", "-y",
                "-f", "f32le", "-ar", str(rate), "-ac", str(channels), "-i", "pipe:0",
                *codec, "-ar", str(output_rate), str(target),
            ],
            stdin=subprocess.PIPE,
        )  # fmt: skip

    def write(self, samples: np.ndarray) -> None:
        try:
            self._process.popen.stdin.write(np.ascontiguousarray(samples.T, dtype="<f4").tobytes())
        except OSError as error:
            raise self._failed() from error

    def finish(self) -> None:
        try:
            self._process.popen.stdin.close()
        except OSError as error:
            raise self._failed() from error
        if self._process.popen.wait() != 0:
            raise self._failed()

    def _failed(self) -> FriendlyError:
        self._process.popen.wait()
        return FriendlyError("The new sound could not be saved. Is the disk full?", self._process.log())

    def close(self) -> None:
        self._process.close()


def join(info: MediaInfo, sound: Path, target: Path) -> None:
    """Lay the cleaned sound under the untouched picture.

    Only the cleaned track is mapped from ``sound``. The original audio is never
    mapped, so it cannot end up in the result by accident.
    """
    suffix = target.suffix.lower()
    command = [
        find_tool("ffmpeg"), "-v", "error", "-nostdin", "-y",
        *LOCAL_ONLY, "-i", str(info.path), *LOCAL_ONLY, "-i", str(sound),
    ]  # fmt: skip
    if info.is_video or (info.has_cover and suffix in {".mp3", ".m4a", ".flac"}):
        command += ["-map", "0:v"]
    command += ["-map", "1:a:0"]
    if info.is_video and _can_copy_subtitles(info, suffix):
        command += ["-map", "0:s"]
    if suffix == ".mkv":
        command += ["-map", "0:t?"]
    command += ["-c", "copy", "-map_metadata", "0", "-map_chapters", "0"]
    language = info.audio[info.default_audio].language
    if language:
        command += ["-metadata:s:a:0", f"language={language}"]
    if suffix in {".mp4", ".m4v", ".mov", ".m4a"}:
        command += ["-movflags", "+faststart"]
    if info.is_video:
        command += ["-disposition:a:0", "default"]
    command.append(str(target))
    done = subprocess.run(command, capture_output=True, stdin=subprocess.DEVNULL, **_no_window())
    if done.returncode != 0:
        raise FriendlyError("The new video could not be saved.", _tail(done.stderr))


def _can_copy_subtitles(info: MediaInfo, suffix: str) -> bool:
    if not info.subtitle_codecs:
        return False
    if suffix == ".mkv":
        return "mov_text" not in info.subtitle_codecs
    allowed = {".webm": {"webvtt"}}.get(suffix, {"mov_text"})
    return set(info.subtitle_codecs) <= allowed


def free_space(folder: Path) -> int:
    return shutil.disk_usage(folder).free
