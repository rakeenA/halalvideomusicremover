"""The real model, on sounds made here. Real recordings are measured in ``bench/``."""

import numpy as np
import pytest

from halal_music_remover import separator
from halal_music_remover.errors import FriendlyError
from halal_music_remover.overlap import clean_stream

RATE = 44100


@pytest.fixture(scope="module")
def model():
    return separator.VoiceKeeper()


def music(seconds: int) -> np.ndarray:
    """A plucked chord progression with a bass and a beat."""
    t = np.arange(seconds * RATE) / RATE
    beat = t % 0.5
    chord = (t // 2).astype(int) % 4
    root = np.array([110.0, 87.31, 130.81, 98.0])[chord]
    tune = sum(np.sin(2 * np.pi * root * k * t) / k for k in (2, 2.5, 3, 4)) * np.exp(-3 * beat)
    bass = np.sin(2 * np.pi * root * t)
    drum = np.sin(2 * np.pi * 55 * beat) * np.exp(-25 * beat)
    return (0.12 * tune + 0.15 * bass + 0.4 * drum).astype(np.float32)


def clean(model, sound):
    return np.concatenate([out for _, out in clean_stream([sound], model)], axis=1)


def test_music_without_a_voice_becomes_nearly_silent(model):
    sound = np.stack([music(24)] * 2)
    out = clean(model, sound)
    assert out.shape == sound.shape
    assert 10 * np.log10((out**2).mean() / (sound**2).mean()) < -20


def test_silence_stays_silent(model):
    assert not clean(model, np.zeros((2, RATE * 13), np.float32)).any()


@pytest.mark.parametrize("channels", [1, 2])
@pytest.mark.parametrize("length", [1, 100, RATE, RATE * 11, RATE * 11 + 1])
def test_any_length_and_layout(model, channels, length):
    sound = np.random.default_rng(1).normal(0, 0.05, (channels, length)).astype(np.float32)
    out = clean(model, sound)
    assert out.shape == sound.shape and np.isfinite(out).all()


def test_the_spectrum_round_trip_is_exact(model):
    """Whatever the model does, getting in and out of its format must cost nothing."""
    sound = np.random.default_rng(2).normal(0, 0.1, (2, model.segment)).astype(np.float32)
    back = model._to_sound(model._to_spectrum(sound), model.segment)
    np.testing.assert_allclose(back, sound, atol=1e-5)


def test_missing_or_damaged_model(tmp_path):
    with pytest.raises(FriendlyError, match="missing"):
        separator.VoiceKeeper(tmp_path)
    (tmp_path / "scnet.int8.onnx").write_bytes(b"not a model")
    with pytest.raises(FriendlyError, match="damaged"):
        separator.VoiceKeeper(tmp_path)


class TestLeftoverGate:
    """The gate may only close when there is no speech AND most of the sound was removed."""

    @pytest.fixture
    def gate(self, monkeypatch):
        gate = separator.LeftoverGate()
        self.speech = np.zeros(RATE * 10 * 16000 // RATE // 512, np.float32)
        monkeypatch.setattr(gate, "speech_probability", lambda sound, rate: self.speech)
        return gate

    def gain(self, gate, kept: float, removed: float):
        voices = np.full((2, RATE * 10), kept, np.float32)
        return gate.gain(voices + removed, voices, RATE)

    def test_leftovers_are_silenced(self, gate):
        assert self.gain(gate, kept=0.05, removed=0.2).max() == 0

    def test_a_voice_the_detector_misses_is_kept(self, gate):
        """Long, drawn-out recitation can look like "no speech" to the detector."""
        assert self.gain(gate, kept=0.2, removed=0.01).min() == 1

    def test_a_convincing_fake_voice_is_silenced_when_nobody_speaks_for_long(self, gate):
        assert self.gain(gate, kept=0.2, removed=0.1).max() == 0
        self.speech[::150] = 0.5  # some speech every 5 seconds or so
        assert self.gain(gate, kept=0.2, removed=0.1).min() == 1

    def test_quiet_speech_under_loud_music_is_kept(self, gate):
        self.speech[:] = 0.5
        assert self.gain(gate, kept=0.02, removed=0.5).min() == 1

    def test_the_second_around_speech_is_kept(self, gate):
        self.speech[150:160] = 0.9  # 4.8 s to 5.1 s
        gain = self.gain(gate, kept=0.05, removed=0.2)
        assert gain[int(3.9 * RATE) : int(6.0 * RATE)].min() == 1
        assert gain[: int(3.5 * RATE)].max() == 0 and gain[int(6.4 * RATE) :].max() == 0
        assert np.abs(np.diff(gain)).max() < 0.001  # faded, so no click


def test_the_detector_knows_noise_from_nothing_said():
    gate = separator.LeftoverGate()
    noise = np.random.default_rng(0).normal(0, 0.05, RATE * 3).astype(np.float32)
    probability = gate.speech_probability(noise, RATE)
    assert len(probability) == 93 and probability.max() < 0.5
    assert len(gate.speech_probability(noise[:100], RATE)) == 0
