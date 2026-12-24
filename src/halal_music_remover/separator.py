"""The model that tells voices from music, run with ONNX Runtime.

SCNet splits sound into drums, bass, other instruments and voices. Only the voices
are kept. ``docs/how-it-works.md`` says where it comes from and how it was chosen.
"""

from __future__ import annotations

import hashlib
import os
from pathlib import Path

import numpy as np

from .errors import FriendlyError

MODEL = Path(__file__).parent / "models" / "scnet.int8.onnx"
SHA256 = "98228931494151762a1c4ab1ec7899a894b1f81fd4a509921a9d2f9bacc50845"

SILENCE = 1e-5
"""Peak level (-100 dB) below which there is nothing to separate."""


def threads() -> int:
    """Leave a little of the processor for the person using the computer."""
    return max(1, min(8, (os.cpu_count() or 2) - 2))


class VoiceKeeper:
    """Keeps voices, drops everything else. Follows :class:`.overlap.Separator`."""

    rate = 44100
    segment = 11 * rate
    overlap = 2 * rate

    _size, _hop, _frames = 4096, 1024, 476
    _voice = slice(12, 16)  # left re, left im, right re, right im of the fourth stem

    def __init__(self, path: Path = MODEL) -> None:
        import onnxruntime as ort

        try:
            data = path.read_bytes()
        except OSError as error:
            raise FriendlyError(
                "The part that recognises music is missing. Please install the app again.", str(error)
            ) from error
        if hashlib.sha256(data).hexdigest() != SHA256:
            raise FriendlyError(
                "The part that recognises music is damaged. Please install the app again.", str(path)
            )
        options = ort.SessionOptions()
        options.intra_op_num_threads = threads()
        options.log_severity_level = 3
        self._model = ort.InferenceSession(data, options, providers=["CPUExecutionProvider"])

        length = self._size + self._hop * (self._frames - 1)
        self._weight = np.zeros(length, np.float32)
        for start in range(0, length - self._size + 1, self._hop):
            self._weight[start : start + self._size] += 1

    def keep(self, mix: np.ndarray) -> np.ndarray:
        if np.abs(mix).max(initial=0) < SILENCE:
            return np.zeros_like(mix)
        stereo = mix if len(mix) == 2 else np.repeat(mix, 2, axis=0)
        mean, spread = float(stereo.mean()), float(stereo.std()) + 1e-8
        spectrum = self._to_spectrum((stereo - mean) / spread)
        voices = self._model.run(None, {"mix_spec": spectrum})[0][:, self._voice]
        out = self._to_sound(voices, mix.shape[1]) * spread
        return out if len(mix) == 2 else out.mean(axis=0, keepdims=True)

    def _to_spectrum(self, stereo: np.ndarray) -> np.ndarray:
        length = self._hop * (self._frames - 1)
        half = self._size // 2
        padded = np.pad(stereo, ((0, 0), (0, length - stereo.shape[1])))
        padded = np.pad(padded, ((0, 0), (half, half)), mode="reflect")
        frames = np.lib.stride_tricks.sliding_window_view(padded, self._size, axis=-1)[:, :: self._hop]
        bins = np.fft.rfft(frames, axis=-1).swapaxes(-1, -2) / self._size**0.5
        parts = np.stack([bins.real, bins.imag], axis=1)  # channel, re/im, bins, frames
        return parts.reshape(1, 4, self._size // 2 + 1, self._frames).astype(np.float32)

    def _to_sound(self, voices: np.ndarray, length: int) -> np.ndarray:
        parts = voices.reshape(2, 2, self._size // 2 + 1, self._frames)
        bins = (parts[:, 0] + 1j * parts[:, 1]).swapaxes(-1, -2) * self._size**0.5
        frames = np.fft.irfft(bins, n=self._size, axis=-1)
        out = np.zeros((2, len(self._weight)), np.float32)
        for i in range(self._frames):
            out[:, i * self._hop : i * self._hop + self._size] += frames[:, i]
        out /= self._weight
        return out[:, self._size // 2 :][:, :length]
