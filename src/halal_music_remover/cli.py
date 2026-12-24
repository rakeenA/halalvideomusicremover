"""Command line: ``halal-music-remover [files and folders]``. With nothing, opens the app."""

from __future__ import annotations

import argparse
import contextlib
import logging
import sys
from pathlib import Path

from . import __version__, media, pipeline
from .errors import Cancelled, FriendlyError
from .jobs import JobList, find_media


def load_separator():
    from .separator import VoiceKeeper

    return VoiceKeeper()


def _say(text: str, **options) -> None:
    print(text, flush=True, **options)


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="halal-music-remover",
        description="Take the music out of videos and keep the voices. Works offline.",
        epilog="With no files, the app window opens.",
    )
    parser.add_argument("files", nargs="*", type=Path, metavar="VIDEO_OR_FOLDER")
    parser.add_argument(
        "-o", "--output", type=Path, metavar="FOLDER", help="where to save (default: next to each original)"
    )
    parser.add_argument(
        "--browser", action="store_true", help="open the app in your web browser instead of a window"
    )
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    return parser


def clean_all(sources: list[Path], folder: Path | None, separator) -> int:
    failed = 0
    live = bool(sys.stdout and sys.stdout.isatty())
    for number, source in enumerate(sources, 1):
        prefix = f"[{number}/{len(sources)}] {source.name}"

        def show(progress: pipeline.Progress, prefix: str = prefix) -> None:
            if live:
                left = f", {progress.seconds_left / 60:.0f} min left" if progress.seconds_left else ""
                _say(f"\r{prefix}: {progress.fraction:4.0%}{left}      ", end="")

        try:
            result = pipeline.clean_file(source, separator, folder, on_progress=show)
        except FriendlyError as error:
            failed += 1
            _say(f"{chr(13) if live else ''}{prefix}: not done. {error.message}")
            if error.detail:
                logging.getLogger(__name__).info(error.detail)
        else:
            _say(f"{chr(13) if live else ''}{prefix}: saved as {result.output}")
            for note in result.notes:
                _say(f"    {note}")
    return failed


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        # Arabic and Bangla names must not crash an old Windows console.
        if stream is not None:
            with contextlib.suppress(AttributeError, ValueError):
                stream.reconfigure(encoding="utf-8", errors="replace")
    arguments = _parser().parse_args(argv)
    logging.basicConfig(level=logging.WARNING, format="%(message)s")

    if not arguments.files:
        from .window import run

        try:
            run(lambda: JobList(load_separator, arguments.output, _download()), browser=arguments.browser)
        except FriendlyError as error:
            _say(error.message)
            return 1
        return 0

    sources, skipped = find_media(arguments.files)
    for path in arguments.files:
        if not path.exists():
            _say(f"Not found: {path}")
    if skipped:
        _say(f"Skipped {skipped} (missing, or already cleaned).")
    if not sources:
        _say("No videos were found there.")
        return 1
    try:
        media.find_tool("ffmpeg")
        failed = clean_all(sources, arguments.output, load_separator())
    except FriendlyError as error:
        _say(error.message)
        return 1
    except (KeyboardInterrupt, Cancelled):
        _say("\nStopped. The video in progress was not saved.")
        return 130
    return 1 if failed else 0


def _download():
    from . import links

    return links.download if links.available() else None


def gui() -> int:
    """Start of the app without a console: opens the window, with any given files already added."""
    if "--clean" in sys.argv[1:]:  # work without the window, as packaging/check_app.py does
        return main([argument for argument in sys.argv[1:] if argument != "--clean"])
    from .window import run

    first = [Path(argument).absolute() for argument in sys.argv[1:]]
    run(lambda: JobList(load_separator, download=_download()), first=first)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
