"""How much music is left, and how well the wanted sound survived.

Everything is compared with the separate recordings the test sound was mixed from.
"""

from __future__ import annotations

import numpy as np
from scipy.linalg import solve
from scipy.signal import fftconvolve


def db(ratio: float) -> float:
    return float(10 * np.log10(max(ratio, 1e-12)))


def energy(x: np.ndarray) -> float:
    return float((x.astype(np.float64) ** 2).sum())


def si_sdr(estimate: np.ndarray, reference: np.ndarray) -> float:
    scale = np.dot(estimate, reference) / max(energy(reference), 1e-12)
    target = scale * reference
    return db(energy(target) / max(energy(estimate - target), 1e-12))


def _project(estimate: np.ndarray, sources: list[np.ndarray], taps: int) -> np.ndarray:
    """Best rebuild of ``estimate`` from short filters applied to ``sources``."""
    size = len(estimate)
    fft = 1 << int(np.ceil(np.log2(size + taps)))
    spectra = [np.fft.rfft(s, fft) for s in sources]
    target = np.fft.rfft(estimate, fft)
    count = len(sources)
    gram = np.zeros((count * taps, count * taps))
    right = np.zeros(count * taps)
    lag = np.arange(taps)[:, None] - np.arange(taps)[None, :]
    for i, a in enumerate(spectra):
        right[i * taps : (i + 1) * taps] = np.fft.irfft(np.conj(a) * target, fft)[:taps]
        for j, b in enumerate(spectra):
            cross = np.fft.irfft(np.conj(a) * b, fft)
            gram[i * taps : (i + 1) * taps, j * taps : (j + 1) * taps] = cross[lag]
    gram += np.eye(len(gram)) * np.trace(gram) / len(gram) * 1e-5
    filters = solve(gram, right, assume_a="sym").reshape(count, taps)
    return sum(fftconvolve(s, h)[:size] for s, h in zip(sources, filters, strict=True))


def music_left(output: np.ndarray, others: list[np.ndarray], music: np.ndarray, taps: int = 256) -> float:
    """Level of the music still in ``output``, in dB relative to the music that went in.

    The interference part of the usual BSS Eval split: what the music explains in
    the output beyond what the ``others`` (speech, effects) already explain.
    -20 dB means a hundredth of the music's energy is left.
    """
    both = _project(output, [*others, music], taps)
    alone = _project(output, others, taps)
    return db(energy(both - alone) / energy(music))
