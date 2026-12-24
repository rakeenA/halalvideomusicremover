"""Short-time Fourier transforms, matching ``torch.stft``/``istft`` with a Hann window."""

from __future__ import annotations

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view


def hann(size: int) -> np.ndarray:
    return (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(size) / size)).astype(np.float32)


def stft(signal: np.ndarray, size: int, hop: int) -> np.ndarray:
    """``(..., samples)`` to complex ``(..., bins, frames)``, centred, reflect-padded."""
    pad = [(0, 0)] * (signal.ndim - 1) + [(size // 2, size // 2)]
    frames = sliding_window_view(np.pad(signal, pad, mode="reflect"), size, axis=-1)[..., ::hop, :]
    return np.fft.rfft(frames * hann(size), axis=-1).astype(np.complex64).swapaxes(-1, -2)


def istft(spectrum: np.ndarray, size: int, hop: int, length: int) -> np.ndarray:
    """Inverse of :func:`stft`, cut or zero-filled to ``length`` samples."""
    window = hann(size)
    frames = np.fft.irfft(spectrum.swapaxes(-1, -2), n=size, axis=-1).astype(np.float32) * window
    count = frames.shape[-2]
    total = size + hop * (count - 1)
    out = np.zeros((*frames.shape[:-2], total), np.float32)
    weight = np.zeros(total, np.float32)
    for i in range(count):
        out[..., i * hop : i * hop + size] += frames[..., i, :]
        weight[i * hop : i * hop + size] += window**2
    out /= np.maximum(weight, 1e-8)
    out = out[..., size // 2 :][..., :length]
    missing = length - out.shape[-1]
    if missing > 0:
        out = np.pad(out, [(0, 0)] * (out.ndim - 1) + [(0, missing)])
    return out
