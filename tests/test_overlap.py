import numpy as np
import pytest

from halal_music_remover.errors import FriendlyError
from halal_music_remover.overlap import clean_stream


class Same:
    rate = 1000

    def __init__(self, segment=100, overlap=20):
        self.segment, self.overlap = segment, overlap

    def keep(self, mix):
        return mix.copy()


def run(signal, separator, block=37):
    blocks = [signal[:, i : i + block] for i in range(0, signal.shape[1], block)]
    pairs = list(clean_stream(blocks, separator))
    return (np.concatenate([p[i] for p in pairs], axis=1) for i in (0, 1))


@pytest.mark.parametrize("length", [1, 19, 79, 80, 81, 99, 100, 101, 160, 179, 180, 181, 1000, 1234])
@pytest.mark.parametrize("overlap", [0, 20, 50])
def test_nothing_is_lost_added_or_changed(length, overlap):
    signal = np.random.default_rng(length).standard_normal((2, length)).astype(np.float32)
    original, cleaned = run(signal, Same(overlap=overlap))
    np.testing.assert_array_equal(original, signal)
    np.testing.assert_allclose(cleaned, signal, atol=1e-4)


def test_empty_input_gives_nothing():
    assert list(clean_stream([], Same())) == []


@pytest.mark.parametrize("bad", [lambda m: m[:, :-1], lambda m: m * np.nan, lambda m: m[:1]])
def test_a_broken_separator_is_an_error_not_a_result(bad):
    separator = Same()
    separator.keep = bad
    with pytest.raises(FriendlyError):
        list(clean_stream([np.ones((2, 500), np.float32)], separator))
