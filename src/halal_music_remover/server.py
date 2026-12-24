"""The app's own web page, served to this computer only.

Listens on 127.0.0.1 with a random port and a random key. Requests without the
key, from another site, or for another host name are refused, so a web page you
happen to have open cannot reach it.
"""

from __future__ import annotations

import hmac
import json
import logging
import mimetypes
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
from collections.abc import Callable
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from . import __version__, links, media
from .errors import FriendlyError
from .jobs import DONE, JobList, find_media

log = logging.getLogger(__name__)

UI = Path(__file__).parent / "ui"
STATIC = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/app.css": ("app.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/icon.svg": ("icon.svg", "image/svg+xml"),
}
MEDIA_TYPES = {".mkv": "video/webm", ".mov": "video/mp4", ".m4v": "video/mp4", ".m4a": "audio/mp4"}
SECURITY = {
    "Content-Security-Policy": "default-src 'self'; frame-ancestors 'none'; base-uri 'none'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
}

Picker = Callable[[str], list[Path]]


def default_output_folder() -> Path:
    videos = Path.home() / ("Movies" if sys.platform == "darwin" else "Videos")
    return (videos if videos.is_dir() else Path.home()) / "Halal Music Remover"


def show_in_folder(path: Path) -> None:
    if sys.platform == "win32":
        subprocess.Popen(f'explorer /select,"{path}"')
    elif sys.platform == "darwin":
        subprocess.Popen(["open", "-R", str(path)])
    else:
        subprocess.Popen(["xdg-open", str(path.parent)])


class _Server(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address) -> None:
        # A video player drops connections all the time; that is not worth a traceback.
        if not isinstance(sys.exc_info()[1], ConnectionError):
            log.exception("request failed")


class App:
    def __init__(self, jobs: JobList, pick: Picker, can_drop_paths: bool = False) -> None:
        self.jobs = jobs
        self.pick = pick
        self.can_drop_paths = can_drop_paths
        self.key = secrets.token_urlsafe(24)
        self.scratch = Path(tempfile.mkdtemp(prefix="halal-music-remover-"))
        self._previews: dict[tuple[int, str], Path] = {}
        self._preview_lock = threading.Lock()
        self._thread: threading.Thread | None = None
        self.server = _Server(("127.0.0.1", 0), self._handler())
        self.port = self.server.server_address[1]
        self.url = f"http://127.0.0.1:{self.port}/?key={self.key}"

    def _handler(self) -> type[Handler]:
        return type("BoundHandler", (Handler,), {"app": self})

    def start(self) -> None:
        self._thread = threading.Thread(target=self.server.serve_forever, name="server", daemon=True)
        self._thread.start()

    def close(self) -> None:
        self.jobs.close()
        if self._thread:
            self.server.shutdown()
            self._thread.join(timeout=5)
        self.server.server_close()
        shutil.rmtree(self.scratch, ignore_errors=True)

    # -- actions, each a small JSON call from the page ----------------------

    def state(self, since: int) -> dict:
        state = self.jobs.wait_for_change(since, timeout=20)
        state |= {"links": links.available(), "dropPaths": self.can_drop_paths, "app": __version__}
        return state

    def add(self, paths: list[Path]) -> dict:
        found, skipped = find_media(paths)
        self.jobs.add(found)
        return {"added": len(found), "skipped": skipped}

    def action(self, name: str, data: dict) -> dict:
        if name == "pick":
            return self.add(self.pick("folder" if data.get("kind") == "folder" else "files"))
        if name == "output-folder":
            if data.get("reset"):
                self.jobs.set_output_folder(None)
            elif chosen := self.pick("folder"):
                self.jobs.set_output_folder(chosen[0])
            return {}
        if name == "link":
            if not links.available():
                raise FriendlyError("Link import is not installed.")
            if data.get("allowed") is not True:
                raise FriendlyError("Please confirm that you may download this video.")
            self.jobs.add_link(
                links.check(str(data.get("link", ""))),
                self.jobs.output_folder or default_output_folder(),
            )
            return {}
        job = self.jobs.get(int(data.get("id", 0)))
        if job is None:
            raise FriendlyError("That video is no longer in the list.")
        if name == "stop":
            self.jobs.stop(job.id)
        elif name == "retry":
            self.jobs.retry(job.id)
        elif name == "remove":
            self.jobs.remove(job.id)
        elif name == "show" and job.output:
            if not job.output.exists():
                raise FriendlyError("The finished video has been moved or deleted.")
            show_in_folder(job.output)
        else:
            raise FriendlyError("The app did not understand that.")
        return {}

    def upload(self, name: str, stream, length: int) -> None:
        """A file dropped in a browser window arrives as data, so keep a copy to work on."""
        safe = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name).strip(". ")[-150:] or "video"
        folder = Path(tempfile.mkdtemp(dir=self.scratch))
        if media.free_space(folder) < length * 2:
            raise FriendlyError("There is not enough free space for this video.")
        target = folder / safe
        with target.open("wb") as file:
            left = length
            while left and (data := stream.read(min(left, 1 << 20))):
                file.write(data)
                left -= len(data)
        if left:
            shutil.rmtree(folder, ignore_errors=True)
            raise FriendlyError("The video did not arrive completely. Please try again.")
        self.jobs.add([target], self.jobs.output_folder or default_output_folder(), temporary=True)

    def media_file(self, job_id: int, which: str, sound_only: bool) -> Path | None:
        job = self.jobs.get(job_id)
        if not job or job.state != DONE:
            return None
        path = job.source if which == "before" else job.output
        if not path or not path.is_file():
            return None
        return self._sound_preview(job_id, which, path) if sound_only else path

    def _sound_preview(self, job_id: int, which: str, path: Path) -> Path | None:
        """Just the sound, in a form every browser plays, for formats it cannot show."""
        with self._preview_lock:
            made = self._previews.get((job_id, which))
            if made and made.is_file():
                return made
            target = self.scratch / f"{job_id}-{which}.webm"
            done = subprocess.run(
                [media.find_tool("ffmpeg"), "-v", "error", "-nostdin", "-y", *media.LOCAL_ONLY,
                 "-i", str(path), "-map", "0:a:0", "-vn", "-af", "aresample=async=1:first_pts=0",
                 "-ac", "2", "-ar", "48000", "-c:a", "libopus", "-b:a", "128k", str(target)],
                capture_output=True, stdin=subprocess.DEVNULL, **media._no_window(),
            )  # fmt: skip
            if done.returncode:
                return None
            self._previews[job_id, which] = target
            return target


class Handler(BaseHTTPRequestHandler):
    app: App
    protocol_version = "HTTP/1.1"
    server_version = "HalalMusicRemover"
    sys_version = ""

    def log_message(self, format: str, *args) -> None:
        log.debug(format, *args)

    # -- who is asking -------------------------------------------------------

    def _host_ok(self) -> bool:
        return self.headers.get("Host") in (f"127.0.0.1:{self.app.port}", f"localhost:{self.app.port}")

    def _origin_ok(self) -> bool:
        origin = self.headers.get("Origin")
        return origin in (f"http://127.0.0.1:{self.app.port}", f"http://localhost:{self.app.port}")

    def _key_ok(self) -> bool:
        cookie = SimpleCookie(self.headers.get("Cookie", "")).get(self._cookie_name())
        return bool(cookie) and hmac.compare_digest(cookie.value, self.app.key)

    def _cookie_name(self) -> str:
        return f"key{self.app.port}"

    # -- answering -----------------------------------------------------------

    def _send(self, status: int, body: bytes, kind: str, extra: dict | None = None) -> None:
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        for name, value in {**SECURITY, **(extra or {})}.items():
            self.send_header(name, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, data: dict, status: int = 200) -> None:
        self._send(status, json.dumps(data).encode(), "application/json")

    def _refuse(self, status: int = 403) -> None:
        self.close_connection = True
        self._json({"error": "Not allowed."}, status)

    def do_GET(self) -> None:
        url = urlsplit(self.path)
        query = parse_qs(url.query)
        if not self._host_ok():
            return self._refuse()
        given = query.get("key", [""])[0]
        if url.path == "/" and given and hmac.compare_digest(given.encode(), self.app.key.encode()):
            cookie = f"{self._cookie_name()}={self.app.key}; HttpOnly; SameSite=Strict; Path=/"
            return self._send(303, b"", "text/plain", {"Set-Cookie": cookie, "Location": "/"})
        if not self._key_ok():
            return self._refuse()
        if url.path in STATIC:
            name, kind = STATIC[url.path]
            return self._send(200, (UI / name).read_bytes(), kind)
        if url.path == "/api/state":
            since = query.get("since", ["-1"])[0]
            return self._json(self.app.state(int(since) if since.lstrip("-").isdigit() else -1))
        if match := re.fullmatch(r"/media/(\d+)/(before|after)(\.sound)?", url.path):
            path = self.app.media_file(int(match[1]), match[2], bool(match[3]))
            return self._file(path) if path else self._refuse(404)
        return self._refuse(404)

    do_HEAD = do_GET

    def do_POST(self) -> None:
        if not (self._host_ok() and self._origin_ok() and self._key_ok()):
            return self._refuse()
        try:
            length = int(self.headers.get("Content-Length", ""))
        except ValueError:
            return self._refuse(411)
        url = urlsplit(self.path)
        try:
            if url.path == "/api/upload":
                name = unquote(parse_qs(url.query).get("name", ["video"])[0])
                self.app.upload(name, self.rfile, length)
                return self._json({"added": 1, "skipped": 0})
            if length > 100_000:
                return self._refuse(413)
            data = json.loads(self.rfile.read(length) or b"{}")
            if not isinstance(data, dict):
                raise ValueError
            return self._json(self.app.action(url.path.removeprefix("/api/"), data))
        except FriendlyError as error:
            self.close_connection = True
            return self._json({"error": error.message}, 400)
        except (ValueError, TypeError):
            return self._refuse(400)

    def _file(self, path: Path) -> None:
        """Send a file, or the part of it the player asked for."""
        size = path.stat().st_size
        start, end, status = 0, size - 1, 200
        match = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range", ""))
        if match and (match[1] or match[2]):
            if match[1]:
                start = int(match[1])
                end = min(int(match[2]), end) if match[2] else end
            else:
                start = max(size - int(match[2]), 0)
            if start > end:
                extra = {"Content-Range": f"bytes */{size}"}
                return self._send(416, b"", "text/plain", extra)
            status = 206
        kind = MEDIA_TYPES.get(path.suffix.lower()) or mimetypes.guess_type(path.name)[0]
        self.send_response(status)
        self.send_header("Content-Type", kind or "application/octet-stream")
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Accept-Ranges", "bytes")
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        for name, value in SECURITY.items():
            self.send_header(name, value)
        self.end_headers()
        if self.command == "HEAD":
            return
        try:
            with path.open("rb") as file:
                file.seek(start)
                left = end - start + 1
                while left and (data := file.read(min(left, 1 << 18))):
                    self.wfile.write(data)
                    left -= len(data)
        except (BrokenPipeError, ConnectionError):
            self.close_connection = True  # the player moved on
