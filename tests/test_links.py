import pytest

from halal_music_remover import links
from halal_music_remover.errors import FriendlyError

yt_dlp = pytest.importorskip("yt_dlp")


def choose(formats):
    """What yt-dlp would pick from ``formats`` with our settings, without any network."""
    with yt_dlp.YoutubeDL({"format": links.FORMAT, "quiet": True, "check_formats": False}) as tool:
        info = {"id": "x", "title": "x", "extractor": "test", "extractor_key": "Test",
                "webpage_url": "https://example.com", "formats": formats}  # fmt: skip
        chosen = tool.process_video_result(info, download=False)
    parts = chosen.get("requested_formats") or [chosen]
    return [p["format_id"] for p in parts]


def stream(name, height=None, video=True, audio=True):
    return {"format_id": name, "url": f"https://example.com/{name}", "ext": "mp4", "height": height,
            "vcodec": "h264" if video else "none", "acodec": "aac" if audio else "none",
            "tbr": (height or 100)}  # fmt: skip


SOUND = stream("sound", video=False)


def test_1080p_is_chosen_over_a_ready_joined_360p():
    formats = [stream("360-joined", 360), SOUND, stream("720", 720, audio=False),
               stream("1080", 1080, audio=False), stream("2160", 2160, audio=False)]  # fmt: skip
    assert choose(formats) == ["1080", "sound"]


def test_works_when_nothing_is_ready_joined():
    assert choose([SOUND, stream("480", 480, audio=False)]) == ["480", "sound"]


def test_works_when_everything_is_ready_joined():
    assert choose([stream("360", 360), stream("720", 720)]) == ["720"]


def test_only_4k_is_better_than_nothing():
    assert choose([SOUND, stream("2160", 2160, audio=False)]) == ["2160", "sound"]


def test_no_way_to_use_a_login(tmp_path):
    options = links.options(tmp_path, lambda status: None)
    assert options["cookiefile"] is None and options["cookiesfrombrowser"] is None
    assert options["usenetrc"] is False and options["allow_unplayable_formats"] is False


@pytest.mark.parametrize("bad", ["", "hello", "file:///c:/x", "javascript:alert(1)", "https://", "ftp://a/b"])
def test_only_web_links(bad):
    with pytest.raises(FriendlyError):
        links.check(bad)


@pytest.mark.parametrize(
    ("error", "says"),
    [
        ("ERROR: Private video. Sign in if you've been granted access", "sign-in"),
        ("ERROR: This video is DRM protected", "copy-protected"),
        ("ERROR: Unsupported URL: https://x", "No video"),
        ("<urlopen error [Errno 11001] getaddrinfo failed>", "internet"),
        ("ERROR: something new", "could not be fetched"),
    ],
)
def test_errors_are_explained(error, says):
    assert says in links.explain(error)
