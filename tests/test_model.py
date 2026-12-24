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
        separator.VoiceKeeper(tmp_path / "gone.onnx")
    (tmp_path / "bad.onnx").write_bytes(b"not a model")
    with pytest.raises(FriendlyError, match="damaged"):
        separator.VoiceKeeper(tmp_path / "bad.onnx")
