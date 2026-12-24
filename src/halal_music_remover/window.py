"""The app window: a plain desktop window around the local page."""

from __future__ import annotations

import json
import logging
import webbrowser
from collections.abc import Callable, Iterable
from pathlib import Path

from .jobs import JobList
from .media import MEDIA_EXTENSIONS
from .server import App

log = logging.getLogger(__name__)
TITLE = "Halal Music Remover"
FILTER = " ".join(f"*{ext}" for ext in sorted(MEDIA_EXTENSIONS))


def run(make_jobs: Callable[[], JobList], browser: bool = False, first: Iterable[Path] = ()) -> None:
    """Open the app in its own window, or in the web browser if there is no window toolkit."""
    if not browser:
        try:
            import webview
        except ImportError:
            log.info("pywebview is not installed; using the browser")
        else:
            return _run_window(webview, make_jobs(), first)
    _run_browser(make_jobs(), first)


def _run_window(webview, jobs: JobList, first: Iterable[Path]) -> None:
    window = None

    def pick(kind: str) -> list[Path]:
        if kind == "folder":
            chosen = window.create_file_dialog(webview.FileDialog.FOLDER)
        else:
            chosen = window.create_file_dialog(
                webview.FileDialog.OPEN,
                allow_multiple=True,
                file_types=(f"Videos and sound ({FILTER.replace(' ', ';')})", "All files (*.*)"),
            )
        return [Path(path) for path in chosen or ()]

    app = App(jobs, pick, can_drop_paths=True)
    app.start()
    app.add(list(first))
    window = webview.create_window(
        TITLE, app.url, width=940, height=720, min_size=(520, 520), text_select=True
    )

    def on_drop(event: dict) -> None:
        files = (event.get("dataTransfer") or {}).get("files") or []
        paths = [file.get("pywebviewFullPath") for file in files]
        result = app.add([Path(path) for path in paths if path])
        window.evaluate_js(f"reportAdded({json.dumps(result)})")

    def on_loaded() -> None:
        from webview.dom import DOMEventHandler

        window.dom.document.events.drop += DOMEventHandler(on_drop, prevent_default=True)

    def on_closing() -> bool:
        if not jobs.busy():
            return True
        return window.create_confirmation_dialog(
            TITLE, "A video is still being worked on. Close anyway? It will not be saved."
        )

    window.events.loaded += on_loaded
    window.events.closing += on_closing
    try:
        webview.start()
    finally:
        app.close()


def _pick_with_tk(kind: str) -> list[Path]:
    import tkinter
    from tkinter import filedialog

    root = tkinter.Tk()
    root.withdraw()
    root.attributes("-topmost", True)
    try:
        if kind == "folder":
            chosen = filedialog.askdirectory(parent=root)
            return [Path(chosen)] if chosen else []
        types = [("Videos and sound", FILTER), ("All files", "*")]
        return [Path(p) for p in filedialog.askopenfilenames(parent=root, filetypes=types)]
    finally:
        root.destroy()


def _run_browser(jobs: JobList, first: Iterable[Path]) -> None:
    app = App(jobs, _pick_with_tk)
    app.add(list(first))
    print(f"{TITLE} is open in your browser. If it is not, go to:\n\n  {app.url}\n")
    print("Leave this window open while you use it. Press Ctrl+C here to close the app.")
    webbrowser.open(app.url)
    try:
        app.server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        app.close()
