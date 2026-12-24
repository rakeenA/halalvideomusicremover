"""Errors that are safe to show to the person using the app."""

from __future__ import annotations


class FriendlyError(Exception):
    """Something went wrong, said in plain words.

    ``message`` is shown as is. ``detail`` holds the technical part (usually the
    end of FFmpeg's log) for bug reports.
    """

    def __init__(self, message: str, detail: str = "") -> None:
        super().__init__(message)
        self.message = message
        self.detail = detail


class Cancelled(Exception):
    """The person stopped the job."""
