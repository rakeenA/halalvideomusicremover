"""The list of videos the app is working through, one at a time."""

from __future__ import annotations

import itertools
import logging
import os
import threading
from collections.abc import Callable, Iterable
from dataclasses import asdict, dataclass, field
from pathlib import Path

from . import media, pipeline
from .errors import Cancelled, FriendlyError
from .overlap import Separator

log = logging.getLogger(__name__)

WAITING, WORKING, DONE, FAILED, STOPPED = "waiting", "working", "done", "failed", "stopped"
FINISHED = {DONE, FAILED, STOPPED}


@dataclass
class Job:
    id: int
    name: str
    source: Path | None = None
    folder: Path | None = None
    link: str | None = None
    temporary: bool = False
    """The source is a copy we made, to be deleted when the job leaves the list."""
    state: str = WAITING
    fraction: float = 0.0
    stage: str = ""
    seconds_left: float | None = None
    message: str = ""
    detail: str = ""
    output: Path | None = None
    result: pipeline.Result | None = None
    stop: threading.Event = field(default_factory=threading.Event, repr=False)

    def as_dict(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "state": self.state,
            "fraction": round(self.fraction, 4),
            "stage": self.stage,
            "secondsLeft": self.seconds_left,
            "message": self.message,
            "detail": self.detail,
            "output": self.output.name if self.output else None,
            "outputFolder": str(self.output.parent) if self.output else None,
            "isVideo": bool(self.output and self.output.suffix.lower() in media.VIDEO_EXTENSIONS),
            "notes": self.result.notes if self.result else [],
            "secondsTaken": self.result.seconds_taken if self.result else None,
            "map": asdict(self.result.music_map) if self.result else None,
        }


def find_media(paths: Iterable[Path]) -> tuple[list[Path], int]:
    """Videos and sound files in ``paths``, looking inside folders.

    Returns them with the number of things that were skipped. Our own earlier
    results are skipped inside folders, so running a folder twice is harmless.
    """
    found: list[Path] = []
    skipped = 0
    for path in paths:
        path = Path(path)
        if path.is_dir():
            for root, folders, names in os.walk(path):
                folders[:] = sorted(f for f in folders if not f.startswith("."))
                for name in sorted(names):
                    item = Path(root, name)
                    if item.suffix.lower() not in media.MEDIA_EXTENSIONS or name.startswith("."):
                        continue
                    if " - no music" in item.stem:
                        skipped += 1
                    else:
                        found.append(item)
        elif path.is_file():
            # A single file is always tried, whatever it is called: FFmpeg decides.
            found.append(path)
        else:
            skipped += 1
    return list(dict.fromkeys(found)), skipped


class JobList:
    """Thread-safe list with one worker. ``version`` goes up on every change."""

    def __init__(
        self,
        load_separator: Callable[[], Separator],
        output_folder: Path | None = None,
        download: Callable[..., Path] | None = None,
    ) -> None:
        self.output_folder = output_folder
        self.version = 0
        self._load = load_separator
        self._download = download
        self._separator: Separator | None = None
        self._jobs: dict[int, Job] = {}
        self._ids = itertools.count(1)
        self._changed = threading.Condition(threading.RLock())
        self._closing = False
        self._thread = threading.Thread(target=self._work, name="worker", daemon=True)
        self._thread.start()

    # -- reading -----------------------------------------------------------

    def snapshot(self) -> dict:
        with self._changed:
            return {
                "version": self.version,
                "jobs": [job.as_dict() for job in self._jobs.values()],
                "outputFolder": str(self.output_folder) if self.output_folder else None,
            }

    def wait_for_change(self, since: int, timeout: float) -> dict:
        with self._changed:
            self._changed.wait_for(lambda: self.version != since or self._closing, timeout)
            return self.snapshot()

    def get(self, job_id: int) -> Job | None:
        with self._changed:
            return self._jobs.get(job_id)

    def busy(self) -> bool:
        with self._changed:
            return any(job.state in (WAITING, WORKING) for job in self._jobs.values())

    # -- changing ----------------------------------------------------------

    def _touch(self) -> None:
        self.version += 1
        self._changed.notify_all()

    def add(self, sources: Iterable[Path], folder: Path | None = None, temporary: bool = False) -> None:
        with self._changed:
            for source in sources:
                job = Job(next(self._ids), source.name, source, folder, temporary=temporary)
                self._jobs[job.id] = job
            self._touch()

    def add_link(self, link: str, folder: Path) -> None:
        with self._changed:
            job = Job(next(self._ids), link, link=link, folder=folder, temporary=True)
            self._jobs[job.id] = job
            self._touch()

    def stop(self, job_id: int) -> None:
        with self._changed:
            job = self._jobs.get(job_id)
            if job and job.state not in FINISHED:
                job.stop.set()
                if job.state == WAITING:
                    job.state = STOPPED
                else:
                    job.stage = "Stopping"
                self._touch()

    def retry(self, job_id: int) -> None:
        with self._changed:
            job = self._jobs.get(job_id)
            if job and job.state in (FAILED, STOPPED):
                job.stop = threading.Event()
                job.state, job.fraction, job.stage = WAITING, 0.0, ""
                job.message = job.detail = ""
                self._touch()

    def remove(self, job_id: int) -> None:
        """Take a finished job off the list. The cleaned video stays where it is."""
        with self._changed:
            job = self._jobs.get(job_id)
            if job and job.state in FINISHED:
                del self._jobs[job_id]
                self._discard_copy(job)
                self._touch()

    def set_output_folder(self, folder: Path | None) -> None:
        with self._changed:
            self.output_folder = folder
            self._touch()

    def close(self) -> None:
        with self._changed:
            self._closing = True
            for job in self._jobs.values():
                job.stop.set()
            self._changed.notify_all()
        self._thread.join(timeout=20)
        for job in self._jobs.values():
            self._discard_copy(job)

    @staticmethod
    def _discard_copy(job: Job) -> None:
        if job.temporary and job.source:
            try:
                job.source.unlink(missing_ok=True)
                job.source.parent.rmdir()
            except OSError:
                pass

    # -- working -----------------------------------------------------------

    def _next(self) -> Job | None:
        with self._changed:
            while not self._closing:
                for job in self._jobs.values():
                    if job.state == WAITING:
                        job.state, job.stage = WORKING, "Getting ready"
                        self._touch()
                        return job
                self._changed.wait()
        return None

    def _work(self) -> None:
        while job := self._next():
            state, message, detail = DONE, "", ""
            try:
                self._run(job)
            except Cancelled:
                state = STOPPED
            except FriendlyError as error:
                state, message, detail = FAILED, error.message, error.detail
            except MemoryError:
                state, message = FAILED, "The computer ran out of memory. Close other apps and try again."
            except Exception as error:  # the worker has to survive whatever one file does
                log.exception("job failed")
                state = FAILED
                message = "Something unexpected went wrong, so nothing was saved."
                detail = f"{type(error).__name__}: {error}"
            with self._changed:
                job.state, job.message, job.detail = state, message, detail
                job.seconds_left = None
                self._touch()

    def _run(self, job: Job) -> None:
        def report(progress: pipeline.Progress) -> None:
            with self._changed:
                if job.stop.is_set():
                    return
                job.fraction, job.stage = progress.fraction, progress.stage
                job.seconds_left = progress.seconds_left
                self._touch()

        if job.link and not job.source:
            if self._download is None:
                raise FriendlyError("Link import is not installed.")
            source = self._download(job.link, report, job.stop.is_set)
            with self._changed:
                job.source, job.name = source, source.name
                self._touch()
        if self._separator is None:
            self._separator = self._load()
        result = pipeline.clean_file(
            job.source,
            self._separator,
            job.folder or self.output_folder,
            on_progress=report,
            is_cancelled=job.stop.is_set,
        )
        with self._changed:
            job.result, job.output, job.fraction = result, result.output, 1.0
