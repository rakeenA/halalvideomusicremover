import subprocess
import sys

import pytest

from conftest import ToneSeparator
from halal_music_remover import cli


@pytest.fixture(autouse=True)
def fake_model(monkeypatch):
    monkeypatch.setattr(cli, "load_separator", ToneSeparator)


def test_a_folder_at_once(make_video, tmp_path, capsys):
    make_video("one.mp4")
    make_video("دو.mp4")
    out = tmp_path / "out"
    assert cli.main([str(tmp_path), "-o", str(out)]) == 0
    assert sorted(p.name for p in out.iterdir()) == ["one - no music.mp4", "دو - no music.mp4"]
    assert "[2/2] دو.mp4: saved as" in capsys.readouterr().out


def test_failures_change_the_exit_code(make_video, tmp_path, capsys):
    bad = tmp_path / "bad.mp4"
    bad.write_text("x")
    assert cli.main([str(bad), str(make_video())]) == 1
    text = capsys.readouterr().out
    assert "bad.mp4: not done." in text and "clip.mp4: saved as" in text


def test_nothing_found(tmp_path, capsys):
    assert cli.main([str(tmp_path)]) == 1
    assert cli.main([str(tmp_path / "missing.mp4")]) == 1
    assert "Not found" in capsys.readouterr().out


def test_runs_as_a_module():
    done = subprocess.run([sys.executable, "-m", "halal_music_remover", "--version"],
                          capture_output=True, text=True)  # fmt: skip
    assert done.returncode == 0 and "2." in done.stdout
