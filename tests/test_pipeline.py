import subprocess
from pathlib import Path

import numpy as np
import pytest

from conftest import MUSIC_HZ, RATE, VOICE_HZ, ToneSeparator, decode, ffmpeg, level, picture_hash
from halal_music_remover import media
from halal_music_remover.errors import Cancelled, FriendlyError
from halal_music_remover.pipeline import clean_file


def assert_music_gone(source: Path, output: Path) -> None:
    before, after = decode(source), decode(output)
    assert level(before, MUSIC_HZ) > -25
    assert level(after, MUSIC_HZ) < -60
    assert abs(level(after, VOICE_HZ) - level(before, VOICE_HZ)) < 1


def test_music_goes_voice_and_picture_stay(make_video, separator):
    source = make_video()
    before = source.read_bytes()
    result = clean_file(source, separator)
    assert result.output == source.with_name("clip - no music.mp4")
    assert_music_gone(source, result.output)
    assert picture_hash(result.output) == picture_hash(source)
    assert source.read_bytes() == before
    assert [p.name for p in source.parent.iterdir() if p.name.startswith(".")] == []


FORMATS = {
    "a.mp4": (".mp4", ()),
    "a.mov": (".mov", ()),
    "a.mkv": (".mkv", ()),
    "a.webm": (".webm", ("-c:v", "libvpx", "-deadline", "realtime", "-c:a", "libopus")),
    "a.avi": (".mp4", ("-c:v", "mpeg4", "-c:a", "libmp3lame")),
    "a.ts": (".mp4", ()),
    "a.flv": (".mkv", ("-c:v", "flv1", "-c:a", "libmp3lame", "-ar", "44100")),
    "a.wmv": (".mkv", ("-c:v", "wmv2", "-c:a", "wmav2")),
    "a.mpg": (".mp4", ("-c:v", "mpeg2video", "-c:a", "mp2")),
    "a.3gp": (".mp4", ("-c:v", "mpeg4", "-c:a", "aac")),
}


@pytest.mark.parametrize("name", FORMATS)
def test_video_formats(name, make_video, separator):
    suffix, extra = FORMATS[name]
    source = make_video(name, extra=extra)
    result = clean_file(source, separator)
    assert result.output.suffix == suffix
    assert_music_gone(source, result.output)
    assert abs(media.probe(result.output).duration - 5) < 0.3


@pytest.mark.parametrize("name", ["a.mp3", "a.wav", "a.flac", "a.m4a", "a.opus", "a.ogg"])
def test_sound_only_files(name, make_video, separator):
    source = make_video(name, video=False)
    result = clean_file(source, separator)
    assert result.output.suffix == source.suffix
    assert_music_gone(source, result.output)


@pytest.mark.parametrize(
    "name",
    [
        "سورة الفاتحة.mp4",
        "বাংলা ভিডিও — ক্লাস ১.mp4",
        '100% done; it\'s "mine" & yours!.mp4'.replace('"', "”"),
        "-starts with a dash.mp4",
        "trailing.dots...and [brackets] %03d.mp4",
        "🕌 " + "long" * 40 + ".mp4",
    ],
)
def test_awkward_names(name, make_video, separator, tmp_path):
    source = make_video(name, folder=tmp_path / "مجلد ফোল্ডার")
    result = clean_file(source, separator)
    assert result.output.name == f"{source.stem} - no music.mp4"
    assert_music_gone(source, result.output)


def test_only_music_becomes_silence(make_video, separator):
    result = clean_file(make_video(speech=False), separator)
    assert np.abs(decode(result.output)[RATE // 10 : -RATE // 10]).max() < 0.01


def test_only_speech_is_left_alone(make_video, separator):
    source = make_video(music=False)
    result = clean_file(source, separator)
    before, after = decode(source), decode(result.output)
    assert abs(level(after, VOICE_HZ) - level(before, VOICE_HZ)) < 0.5
    assert max(result.music_map.removed) < 0.02


def test_sound_stays_in_step_with_the_picture(make_video, separator, tmp_path):
    """A click two seconds in, with audio that starts late, must not move."""
    source = tmp_path / "late.mkv"
    ffmpeg(
        "-f", "lavfi", "-i", "testsrc2=s=160x120:r=25:d=6",
        "-itsoffset", "0.7", "-f", "lavfi", "-i",
        "aevalsrc='0.8*sin(2*PI*300*t)*between(t,2,2.05)':d=5:s=48000",
        "-map", "0:v", "-map", "1:a", str(source),
    )  # fmt: skip
    result = clean_file(source, separator)
    rate = 8000

    def click(path):
        raw = subprocess.run(
            [media.find_tool("ffmpeg"), "-v", "error", "-i", str(path), "-map", "0:a", "-af",
             "aresample=async=1:first_pts=0", "-ac", "1", "-ar", str(rate), "-f", "f32le", "-"],
            check=True, capture_output=True,
        ).stdout  # fmt: skip
        return np.argmax(np.abs(np.frombuffer(raw, "<f4")) > 0.3) / rate

    assert click(source) == pytest.approx(2.7, abs=0.03)
    assert click(result.output) == pytest.approx(click(source), abs=0.02)


def test_only_the_cleaned_track_is_kept(make_video, separator, tmp_path):
    first = make_video("one.mp4")
    source = tmp_path / "two tracks.mkv"
    ffmpeg("-i", str(first), "-map", "0:v", "-map", "0:a", "-map", "0:a", "-c", "copy", str(source))
    result = clean_file(source, separator)
    assert len(media.probe(result.output).audio) == 1
    assert any("2 sound tracks" in note for note in result.notes)
    assert_music_gone(source, result.output)


def test_surround_is_mixed_to_stereo(make_video, separator):
    source = make_video(extra=("-ac", "6"))
    result = clean_file(source, separator)
    assert media.probe(result.output).audio[0].channels == 2
    assert result.notes


def test_subtitles_and_chapters_survive(make_video, separator, tmp_path):
    first = make_video("one.mp4")
    subtitles = tmp_path / "s.srt"
    subtitles.write_text("1\n00:00:01,000 --> 00:00:02,000\nالسلام عليكم\n", encoding="utf-8")
    source = tmp_path / "subs.mkv"
    ffmpeg("-i", str(first), "-i", str(subtitles), "-map", "0", "-map", "1", "-c", "copy", str(source))
    assert media.probe(clean_file(source, separator).output).subtitle_codecs == ("subrip",)


def test_lost_subtitles_are_mentioned(make_video, separator, tmp_path):
    subtitles = tmp_path / "s.srt"
    subtitles.write_text("1\n00:00:01,000 --> 00:00:02,000\nhello\n", encoding="utf-8")
    source = tmp_path / "subs.vob"
    first = make_video("one.mkv", extra=("-c:v", "mpeg4"))
    ffmpeg("-i", str(first), "-i", str(subtitles), "-map", "0", "-map", "1", "-c", "copy",
           "-f", "matroska", str(source))  # fmt: skip
    result = clean_file(source, separator)
    assert result.output.suffix == ".mp4"
    assert any("subtitles" in note for note in result.notes)


def test_a_file_that_does_not_say_how_long_it_is(make_video, separator, tmp_path):
    """Recordings made in a web browser are like this."""
    first = make_video("one.mkv")
    source = tmp_path / "recording.mkv"
    with source.open("wb") as file:  # a pipe cannot be rewound to fill in the length
        subprocess.run([media.find_tool("ffmpeg"), "-v", "error", "-i", str(first), "-c", "copy",
                        "-f", "matroska", "-live", "1", "pipe:1"], stdout=file, check=True)  # fmt: skip
    assert media.probe(source).duration == 0
    progress = []
    result = clean_file(source, separator, on_progress=progress.append)
    assert {p.fraction for p in progress if p.stage == "Removing music"} == {0}
    assert abs(media.probe(result.output).duration - 5) < 0.3


def test_nothing_is_overwritten(make_video, separator):
    source = make_video()
    first = clean_file(source, separator).output
    kept = first.read_bytes()
    second = clean_file(source, separator).output
    assert second.name == "clip - no music (2).mp4"
    assert first.read_bytes() == kept


def leftovers(folder: Path) -> list[str]:
    return sorted(p.name for p in folder.iterdir())


def test_failure_leaves_nothing_behind(make_video, tmp_path):
    """The old version handed back the music-only track here. Never again."""

    class Broken(ToneSeparator):
        def keep(self, mix):
            if self.calls:
                raise RuntimeError("model fell over")
            return super().keep(mix)

    source = make_video()
    with pytest.raises(RuntimeError):
        clean_file(source, Broken())
    assert leftovers(tmp_path) == ["clip.mp4"]


def test_cancelling_leaves_nothing_behind(make_video, separator, tmp_path):
    source = make_video()
    with pytest.raises(Cancelled):
        clean_file(source, separator, is_cancelled=lambda: separator.calls > 0)
    assert leftovers(tmp_path) == ["clip.mp4"]


def test_long_files_are_streamed(make_video, tmp_path):
    """Half an hour goes through in pieces, never as one big array."""
    source = tmp_path / "long.mp4"
    ffmpeg("-f", "lavfi", "-i", "color=s=32x32:r=1:d=1800", "-f", "lavfi", "-i",
           "sine=f=300:r=44100:d=1800", "-shortest", "-b:a", "48k", str(source))  # fmt: skip
    seen = []

    class Quick(ToneSeparator):
        def keep(self, mix):
            seen.append(mix.shape[1])
            return mix

    progress = []
    result = clean_file(source, Quick(segment=RATE * 12, overlap=RATE), on_progress=progress.append)
    assert abs(media.probe(result.output).duration - 1800) < 1
    assert max(seen) == RATE * 12 and len(seen) > 150
    fractions = [p.fraction for p in progress]
    assert fractions == sorted(fractions) and fractions[-1] == 1


class TestClearErrors:
    def check(self, path, match, separator):
        with pytest.raises(FriendlyError, match=match):
            clean_file(path, separator)

    def test_missing(self, tmp_path, separator):
        self.check(tmp_path / "gone.mp4", "could not be found", separator)

    def test_empty(self, tmp_path, separator):
        (tmp_path / "e.mp4").touch()
        self.check(tmp_path / "e.mp4", "is empty", separator)

    def test_not_a_video(self, tmp_path, separator):
        (tmp_path / "n.mp4").write_text("hello " * 500)
        self.check(tmp_path / "n.mp4", "could not be opened", separator)

    def test_no_sound(self, make_video, separator):
        self.check(make_video(speech=False, music=False), "has no sound", separator)

    def test_folder(self, tmp_path, separator):
        self.check(tmp_path, "could not be found", separator)

    def test_disk_full(self, make_video, separator, monkeypatch):
        monkeypatch.setattr(media, "free_space", lambda folder: 1000)
        self.check(make_video(), "not enough free space", separator)


def test_a_playlist_cannot_reach_the_internet(tmp_path, separator):
    playlist = tmp_path / "sneaky.mp4"
    playlist.write_text("#EXTM3U\n#EXTINF:5,\nhttp://127.0.0.1:9/a.ts\n#EXT-X-ENDLIST\n")
    with pytest.raises(FriendlyError):
        clean_file(playlist, separator)
