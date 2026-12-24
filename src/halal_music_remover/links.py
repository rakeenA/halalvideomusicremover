"""Optional: fetch a video from a link, for videos you have the right to download.

Kept deliberately small. It uses yt-dlp's public access only. There is no way to
pass a login, cookies or a password, and protected videos are refused.
"""

from __future__ import annotations

import importlib.util
import re
import shutil
import tempfile
from collections.abc import Callable
from pathlib import Path
from urllib.parse import urlsplit

from .errors import Cancelled, FriendlyError
from .media import find_tool
from .pipeline import Progress

# The best picture up to 1080p with the best sound, joined if they come apart.
# (The old version could land on 360p here.)
FORMAT = "bestvideo[height<=1080]+bestaudio/best[height<=1080]/bestvideo+bestaudio/best"


def available() -> bool:
    return importlib.util.find_spec("yt_dlp") is not None


def check(link: str) -> str:
    link = link.strip()
    parts = urlsplit(link)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise FriendlyError("That does not look like a video link. It should start with https://")
    return link


def options(folder: Path, hook: Callable[[dict], None]) -> dict:
    return {
        "format": FORMAT,
        "merge_output_format": "mp4/mkv",
        "outtmpl": str(folder / "%(title).120B.%(ext)s"),
        "windowsfilenames": True,
        "noplaylist": True,
        "playlist_items": "1",
        "progress_hooks": [hook],
        "quiet": True,
        "noprogress": True,
        "no_warnings": True,
        "ffmpeg_location": find_tool("ffmpeg"),
        # Never pick up saved logins from a config file, netrc or a browser.
        "usenetrc": False,
        "cookiefile": None,
        "cookiesfrombrowser": None,
        "allow_unplayable_formats": False,
    }


def explain(error: str) -> str:
    text = error.lower()
    if re.search(r"private|log ?in|sign in|members[- ]only|cookies|password|age", text):
        return "This video needs a sign-in, so it cannot be fetched here."
    if "drm" in text:
        return "This video is copy-protected, so it cannot be fetched."
    if re.search(r"unsupported url|no video", text):
        return "No video was found at that link."
    if re.search(r"resolve|timed out|connection|network|getaddrinfo", text):
        return "The website could not be reached. Check your internet connection."
    return "That video could not be fetched. The site may have changed; updating yt-dlp often helps."


def download(
    link: str,
    report: Callable[[Progress], None],
    is_cancelled: Callable[[], bool],
) -> Path:
    import yt_dlp

    link = check(link)
    folder = Path(tempfile.mkdtemp(prefix="halal-music-remover-"))

    def hook(status: dict) -> None:
        if is_cancelled():
            raise Cancelled
        if status.get("status") == "downloading":
            total = status.get("total_bytes") or status.get("total_bytes_estimate") or 0
            share = status.get("downloaded_bytes", 0) / total if total else 0
            report(Progress(share * 0.02, "Fetching the video", status.get("eta")))

    report(Progress(0.0, "Fetching the video"))
    try:
        with yt_dlp.YoutubeDL(options(folder, hook)) as tool:
            tool.extract_info(link, download=True)
        files = [f for f in folder.iterdir() if f.is_file() and f.suffix not in (".part", ".ytdl")]
        if not files:
            raise FriendlyError("No video was found at that link.")
        return max(files, key=lambda f: f.stat().st_size)
    except BaseException as error:
        shutil.rmtree(folder, ignore_errors=True)
        if is_cancelled():
            raise Cancelled from error
        if isinstance(error, yt_dlp.utils.DownloadError):
            raise FriendlyError(explain(str(error)), str(error)) from error
        raise
