import time

import pytest

from conftest import ToneSeparator
from halal_music_remover.errors import FriendlyError
from halal_music_remover.jobs import DONE, FAILED, STOPPED, JobList, find_media


@pytest.fixture
def jobs():
    made = []

    def make(separator=ToneSeparator, **options):
        made.append(JobList(separator, **options))
        return made[-1]

    yield make
    for each in made:
        each.close()


def finish(jobs: JobList, timeout: float = 120) -> list[dict]:
    end = time.monotonic() + timeout
    while jobs.busy():
        assert time.monotonic() < end, jobs.snapshot()
        jobs.wait_for_change(jobs.version, 0.5)
    return jobs.snapshot()["jobs"]


def test_one_bad_file_does_not_stop_the_rest(jobs, make_video, tmp_path):
    bad = tmp_path / "bad.mp4"
    bad.write_text("not a video")
    todo = jobs()
    todo.add([make_video("one.mp4"), bad, make_video("three.mp4")])
    result = finish(todo)
    assert [job["state"] for job in result] == [DONE, FAILED, DONE]
    assert "could not be opened" in result[1]["message"]
    assert result[0]["map"]["original"]


def test_a_crash_in_the_model_is_reported_not_hidden(jobs, make_video):
    class Broken(ToneSeparator):
        def keep(self, mix):
            raise RuntimeError("boom")

    todo = jobs(Broken)
    todo.add([make_video()])
    (job,) = finish(todo)
    assert job["state"] == FAILED and job["output"] is None
    assert "nothing was saved" in job["message"] and "boom" in job["detail"]


def test_a_missing_model_is_reported(jobs, make_video):
    def load():
        raise FriendlyError("The part that recognises music is missing.")

    todo = jobs(load)
    todo.add([make_video()])
    assert "missing" in finish(todo)[0]["message"]


def test_stop_then_try_again(jobs, make_video):
    class Slow(ToneSeparator):
        def keep(self, mix):
            time.sleep(0.05)
            return super().keep(mix)

    todo = jobs(Slow)
    todo.add([make_video("a.mp4", seconds=60), make_video("b.mp4")])
    todo.stop(2)
    assert todo.get(2).state == STOPPED
    while todo.get(1).fraction == 0:
        time.sleep(0.02)
    todo.stop(1)
    assert [job["state"] for job in finish(todo)] == [STOPPED, STOPPED]
    todo.retry(2)
    assert todo.get(2).state != STOPPED
    assert finish(todo)[1]["state"] == DONE


def test_taking_a_job_off_the_list_keeps_the_result(jobs, make_video, tmp_path):
    todo = jobs(output_folder=tmp_path / "out")
    todo.add([make_video()])
    finish(todo)
    output = todo.get(1).output
    todo.remove(1)
    assert todo.snapshot()["jobs"] == [] and output.exists()


def test_a_running_job_cannot_be_removed(jobs, make_video):
    todo = jobs(lambda: time.sleep(0.5) or ToneSeparator())
    todo.add([make_video()])
    todo.remove(1)
    assert todo.get(1) is not None


def test_find_media_looks_inside_folders(tmp_path):
    for name in ["b.mp4", "a.MKV", "notes.txt", ".hidden.mp4", "b - no music.mp4", "sub/درس.webm"]:
        path = tmp_path / name
        path.parent.mkdir(exist_ok=True)
        path.touch()
    found, skipped = find_media([tmp_path, tmp_path / "b.mp4", tmp_path / "gone.mp4"])
    assert [p.name for p in found] == ["a.MKV", "b.mp4", "درس.webm"]
    assert skipped == 2
