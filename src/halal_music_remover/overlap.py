"""Run a separator over sound of any length without holding it all in memory."""

from __future__ import annotations

from collections.abc import Iterable, Iterator
from typing import Protocol

import numpy as np

from .errors import FriendlyError


class Separator(Protocol):
    """Anything that can take the music out of one fixed-length piece of sound."""

    rate: int
    segment: int
    """Samples handed to :meth:`keep` each time."""
    overlap: int
    """Samples shared by neighbouring pieces, blended so no join can be heard."""

    def keep(self, mix: np.ndarray) -> np.ndarray:
        """``(channels, segment)`` in, the same shape out with the music gone."""
        ...


def _fade_window(segment: int, overlap: int) -> np.ndarray:
    window = np.ones(segment, np.float32)
    if overlap:
        ramp = np.sin(0.5 * np.pi * (np.arange(overlap) + 0.5) / overlap) ** 2
        window[:overlap] = ramp
        window[-overlap:] = ramp[::-1]
    return window


def clean_stream(
    blocks: Iterable[np.ndarray], separator: Separator
) -> Iterator[tuple[np.ndarray, np.ndarray]]:
    """Yield matching ``(original, cleaned)`` pieces, in order, with nothing lost or added."""
    segment, overlap = separator.segment, separator.overlap
    if not 0 <= overlap <= segment // 2:
        raise ValueError("overlap must be between 0 and half a segment")
    hop = segment - overlap
    window = _fade_window(segment, overlap)

    queue: list[np.ndarray] = []
    queued = 0
    current: np.ndarray | None = None  # the segment being worked on
    tail: np.ndarray | None = None  # faded end of the previous segment

    def process(mix: np.ndarray, first: bool) -> tuple[np.ndarray, np.ndarray]:
        nonlocal tail
        cleaned = np.asarray(separator.keep(mix), dtype=np.float32)
        if cleaned.shape != mix.shape or not np.isfinite(cleaned).all():
            # Never let a bad result through as if it were clean sound.
            raise FriendlyError(
                "The music could not be separated, so nothing was saved.",
                f"separator returned {cleaned.shape} for {mix.shape}, "
                f"finite={bool(np.isfinite(cleaned).all())}",
            )
        faded = cleaned * window
        if first:
            faded[:, :overlap] = cleaned[:, :overlap]  # nothing before it to blend with
        elif tail is not None:
            faded[:, :overlap] += tail
        tail = faded[:, hop:].copy()
        return mix[:, :hop], faded[:, :hop]

    first = True
    for block in blocks:
        queue.append(block)
        queued += block.shape[1]
        while queued >= (segment if current is None else hop):
            joined = np.concatenate(queue, axis=1)
            need = segment if current is None else hop
            fresh, rest = joined[:, :need], joined[:, need:]
            queue, queued = [rest], rest.shape[1]
            current = fresh if current is None else np.concatenate([current[:, hop:], fresh], axis=1)
            yield process(current, first)
            first = False

    rest = np.concatenate(queue, axis=1) if queue else None
    carried = current[:, hop:] if current is not None else None
    parts = [part for part in (carried, rest) if part is not None and part.shape[1]]
    if not parts:
        return
    last = np.concatenate(parts, axis=1)
    length = last.shape[1]
    mix = np.pad(last, ((0, 0), (0, segment - length)))
    original, cleaned = process(mix, first)
    if length > hop:
        original = mix
        # The very end has no next segment to blend into, so undo its fade-out.
        cleaned = np.concatenate([cleaned, tail / window[hop:]], axis=1)
    yield original[:, :length], cleaned[:, :length]
