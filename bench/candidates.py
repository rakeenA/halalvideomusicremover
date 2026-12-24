"""Every separator that was measured. Only the chosen one ships with the app.

Each entry follows :class:`halal_music_remover.overlap.Separator`.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import onnxruntime as ort

from dsp import istft, stft
from halal_music_remover.separator import VoiceKeeper, threads

RATE = 44100
MODELS = Path(__file__).parent.parent / ".downloads" / "models"


def session(name: str, provider: str = "CPUExecutionProvider") -> ort.InferenceSession:
    options = ort.SessionOptions()
    options.intra_op_num_threads = threads()
    options.log_severity_level = 3
    return ort.InferenceSession(str(MODELS / name), options, providers=[provider])


class Tiger:
    """TIGER for Divide and Remaster: mixture minus its music stem."""

    rate, segment, overlap = RATE, 12 * RATE, RATE

    def __init__(self) -> None:
        self._model = session("tiger.int8.onnx")

    def keep(self, mix):
        music = []
        for channel in mix:
            spectrum = stft(channel, 2048, 512)
            feed = np.stack([spectrum.real, spectrum.imag])[None].astype(np.float32)
            parts = self._model.run(None, {"mix_spec": feed})[0][0]
            music.append(istft(parts[2] + 1j * parts[3], 2048, 512, mix.shape[1]))
        return mix - np.stack(music)


class Mrx:
    """MRX (cocktail fork): mixture minus its music stem."""

    rate, segment, overlap = RATE, 12 * RATE, RATE
    sizes = (1024, 2048, 8192)

    def __init__(self) -> None:
        self._model = session("mrx.int8.onnx")

    def keep(self, mix):
        rms = float(np.sqrt((mix**2).mean())) + 1e-9
        gain = 10 ** (-24 / 20) / rms  # close to the -27 LUFS it was trained at
        spectra = [stft(mix * gain, n, 256) / n**0.5 for n in self.sizes]
        masks = self._model.run(None, {f"mag_{n}": abs(s) for n, s in zip(self.sizes, spectra, strict=True)})
        stems = 0
        for n, spectrum, mask in zip(self.sizes, spectra, masks, strict=True):
            stems = stems + istft(mask * spectrum[:, None] * n**0.5, n, 256, mix.shape[1])
        return mix - stems[:, 0] / gain


class HtDemucs:
    """What version 1 used: keeps the voice only."""

    rate, segment, overlap = RATE, 343980, 343980 // 4

    def __init__(self) -> None:
        self._model = session("htdemucs.onnx")

    def keep(self, mix):
        stereo = np.repeat(mix, 2, axis=0) if len(mix) == 1 else mix
        voice = self._model.run(["stems"], {"mix": stereo[None].astype(np.float32)})[0][0][3]
        return voice if len(mix) == 2 else voice.mean(axis=0, keepdims=True)


class Nothing:
    """The untouched original, as a baseline."""

    rate, segment, overlap = RATE, 12 * RATE, 0

    def keep(self, mix):
        return mix


CANDIDATES = {
    "original": Nothing,
    "app": VoiceKeeper,
    "scnet": lambda: VoiceKeeper(gate=False),
    "htdemucs": HtDemucs,
    "mrx": Mrx,
    "tiger": Tiger,
}
