"""The models that find the voices, run with ONNX Runtime.

SCNet splits sound into drums, bass, other instruments and voices, and only the
voices are kept. Now and then it takes an instrument for a voice, which is easy to
hear where nobody is speaking. Silero VAD, a small speech detector, silences those
places. ``docs/how-it-works.md`` says how both were chosen and tested.
"""

from __future__ import annotations

import hashlib
import os
from pathlib import Path

import numpy as np

from .errors import FriendlyError

MODELS = Path(__file__).parent / "models"
SHA256 = {
    "scnet.int8.onnx": "98228931494151762a1c4ab1ec7899a894b1f81fd4a509921a9d2f9bacc50845",
    "silero_vad_v6.onnx": "4cbf549b8326f60f80f2536d9eefeb450a9abe83365a098031c89719f1be17d2",
}

SILENCE = 1e-5
"""Peak level (-100 dB) below which there is nothing to separate."""


def threads() -> int:
    """Leave a little of the processor for the person using the computer."""
    return max(1, min(8, (os.cpu_count() or 2) - 2))


def load_model(folder: Path, name: str, thread_count: int):
    """Open a model file, after making sure it is exactly the one we tested."""
    import onnxruntime as ort

    try:
        data = (folder / name).read_bytes()
    except OSError as error:
        raise FriendlyError(
            "A part of the app is missing. Please install the app again.", str(error)
        ) from error
    if hashlib.sha256(data).hexdigest() != SHA256[name]:
        raise FriendlyError("A part of the app is damaged. Please install the app again.", str(folder / name))
    options = ort.SessionOptions()
    options.intra_op_num_threads = thread_count
    options.log_severity_level = 3
    return ort.InferenceSession(data, options, providers=["CPUExecutionProvider"])


class LeftoverGate:
    """Silences what is left of the music where nobody is speaking.

    Cutting a real voice would be worse than leaving a little music, and the detector
    can hear long, drawn-out recitation as "not speech". So its word alone is not
    enough. A moment is only silenced when there is no sign of speech

    - within a second of it, and more sound was taken out than kept, or
    - within three seconds of it, and at least some sound was taken out.

    Speech, recitation or a nasheed with nothing behind it meets neither.
    """

    step = 0.032
    """Seconds per decision."""
    unlikely = 0.1
    """Speech probability below which the detector counts as almost sure."""
    near, far = 1.0, 3.0
    """Seconds around any speech that are left alone, with much and with little taken out."""
    some = 0.05
    """Share of the kept energy that counts as "some sound was taken out" (-13 dB)."""

    def __init__(self, folder: Path = MODELS) -> None:
        self._model = load_model(folder, "silero_vad_v6.onnx", 1)

    def gain(self, mix: np.ndarray, voices: np.ndarray, rate: int) -> np.ndarray:
        """How much of each sample to keep, 0 to 1, for ``(channels, samples)`` input."""
        samples = mix.shape[1]
        speech = self.speech_probability(voices.mean(axis=0), rate)
        count = len(speech)
        if count == 0:
            return np.ones(samples, np.float32)
        size = samples // count
        kept = self._energy(voices, count, size)
        removed = self._energy(mix - voices, count, size)
        near, far = round(self.near / self.step), round(self.far / self.step)
        average = np.ones(2 * near + 1)
        kept, removed = (np.convolve(energy, average, "same") for energy in (kept, removed))
        silent_near, silent_far = (
            _windows(speech, n, "edge").max(axis=-1) < self.unlikely for n in (near, far)
        )
        keep = ~((silent_near & (removed > kept)) | (silent_far & (removed > kept * self.some)))
        smooth = _windows(keep.astype(np.float32), 2, "edge").mean(axis=-1)
        return np.interp(np.arange(samples), (np.arange(count) + 0.5) * size, smooth).astype(np.float32)

    def speech_probability(self, sound: np.ndarray, rate: int) -> np.ndarray:
        """One probability for every 32 ms of single-channel sound."""
        length = len(sound) * 16000 // rate
        half = length // 2 + 1
        spectrum = np.fft.rfft(sound)[:half]
        spectrum = np.pad(spectrum, (0, half - len(spectrum)))
        sound = np.fft.irfft(spectrum, n=length) * (length / len(sound)) if length else sound[:0]
        blocks = sound[: length // 512 * 512].astype(np.float32).reshape(-1, 512)
        if len(blocks) == 0:
            return np.zeros(0, np.float32)
        before = np.roll(blocks[:, -64:], 1, axis=0)  # each block also sees the end of the last one
        before[0] = 0
        state = np.zeros((1, 1, 128), np.float32)
        feed = {"input": np.concatenate([before, blocks], axis=1), "h": state, "c": state}
        return self._model.run(None, feed)[0].ravel()

    @staticmethod
    def _energy(sound: np.ndarray, count: int, size: int) -> np.ndarray:
        return (sound[:, : count * size].reshape(-1, count, size) ** 2).sum(axis=(0, 2))


def _windows(values: np.ndarray, reach: int, edge: str) -> np.ndarray:
    return np.lib.stride_tricks.sliding_window_view(np.pad(values, reach, mode=edge), 2 * reach + 1)


class VoiceKeeper:
    """Keeps voices, drops everything else. Follows :class:`.overlap.Separator`."""

    rate = 44100
    segment = 11 * rate
    overlap = 2 * rate

    _size, _hop, _frames = 4096, 1024, 476
    _voice = slice(12, 16)  # left re, left im, right re, right im of the fourth stem

    def __init__(self, folder: Path = MODELS, gate: bool = True) -> None:
        self._model = load_model(folder, "scnet.int8.onnx", threads())
        self._gate = LeftoverGate(folder) if gate else None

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
        if self._gate:
            out *= self._gate.gain(stereo, out, self.rate)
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
