import http.client
import json
import time
from urllib.parse import quote

import pytest

from conftest import ToneSeparator
from halal_music_remover import server
from halal_music_remover.jobs import JobList


class Client:
    def __init__(self, app):
        self.app = app
        self.origin = f"http://127.0.0.1:{app.port}"
        self.headers = {"Cookie": f"key{app.port}={app.key}", "Origin": self.origin}

    def send(self, method, path, body=None, headers=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.app.port, timeout=30)
        connection.request(method, path, body, self.headers if headers is None else headers)
        reply = connection.getresponse()
        reply.body = reply.read()
        connection.close()
        return reply

    def ask(self, action, **data):
        reply = self.send("POST", f"/api/{action}", json.dumps(data))
        return reply.status, json.loads(reply.body)

    def finished(self):
        for _ in range(300):
            state = json.loads(self.send("GET", "/api/state").body)
            if state["jobs"] and all(j["state"] in ("done", "failed") for j in state["jobs"]):
                return state
            time.sleep(0.2)
        raise AssertionError(state)


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(server, "default_output_folder", lambda: tmp_path / "Videos")
    app = server.App(JobList(ToneSeparator), lambda kind: app.picks)
    app.picks = []
    app.start()
    yield Client(app)
    app.close()
    assert not app.scratch.exists()


def test_the_page_needs_the_key(client):
    assert client.send("GET", "/", headers={}).status == 403
    assert client.send("GET", "/api/state", headers={}).status == 403
    assert client.send("GET", "/?key=wrong", headers={}).status == 403
    assert client.send("GET", "/?key=%D8%B3", headers={}).status == 403
    reply = client.send("GET", f"/?key={client.app.key}", headers={})
    assert reply.status == 303 and "HttpOnly; SameSite=Strict" in reply.getheader("Set-Cookie")
    assert client.send("GET", "/").status == 200


def test_other_websites_are_refused(client):
    foreign = {**client.headers, "Origin": "https://example.com"}
    assert client.send("POST", "/api/pick", "{}", foreign).status == 403
    no_origin = {"Cookie": client.headers["Cookie"]}
    assert client.send("POST", "/api/pick", "{}", no_origin).status == 403
    rebound = {**client.headers, "Host": "evil.example"}
    assert client.send("GET", "/", headers=rebound).status == 403


@pytest.mark.parametrize(
    "path", ["/../server.py", "/ui/../server.py", "/media/1/after", "/x", "/media/1/%2e%2e"]
)
def test_unknown_addresses(client, path):
    assert client.send("GET", path).status == 404


@pytest.mark.parametrize("body", ["", "[]", "nonsense", '{"id": "x"}', '{"id": null}', '{"id": 9}'])
def test_nonsense_requests_are_refused(client, body):
    assert client.send("POST", "/api/stop", body).status == 400


def test_pick_clean_and_play(client, make_video):
    client.app.picks = [make_video("درس.mp4")]
    assert client.ask("pick", kind="files") == (200, {"added": 1, "skipped": 0})
    (job,) = client.finished()["jobs"]
    assert job["output"] == "درس - no music.mp4"

    whole = client.send("GET", "/media/1/after")
    assert whole.status == 200 and whole.getheader("Content-Type") == "video/mp4"
    size = len(whole.body)

    def part(text):
        reply = client.send("GET", "/media/1/after", headers={**client.headers, "Range": text})
        return reply.status, reply.getheader("Content-Range"), reply.body

    assert part("bytes=10-19") == (206, f"bytes 10-19/{size}", whole.body[10:20])
    assert part("bytes=-5") == (206, f"bytes {size - 5}-{size - 1}/{size}", whole.body[-5:])
    assert part(f"bytes={size - 3}-") == (206, f"bytes {size - 3}-{size - 1}/{size}", whole.body[-3:])
    assert part(f"bytes={size}-")[0] == 416
    assert client.send("GET", "/media/1/before.sound").getheader("Content-Type") == "video/webm"


def test_a_dropped_file_is_copied_cleaned_and_the_copy_deleted(client, make_video, tmp_path):
    data = make_video().read_bytes()
    name = quote("../../বাংলা: ভিডিও?.mp4")
    assert client.send("POST", f"/api/upload?name={name}", data).status == 200
    (job,) = client.finished()["jobs"]
    assert job["state"] == "done", job
    assert (tmp_path / "Videos" / job["output"]).is_file()
    copy = client.app.jobs.get(1).source
    assert client.app.scratch in copy.parents
    client.ask("remove", id=1)
    assert not copy.exists() and (tmp_path / "Videos" / job["output"]).is_file()


def test_output_folder_can_be_chosen_and_reset(client, tmp_path):
    client.app.picks = [tmp_path]
    client.ask("output-folder")
    assert client.app.jobs.output_folder == tmp_path
    client.ask("output-folder", reset=True)
    assert client.app.jobs.output_folder is None


def test_links_need_a_promise(client, monkeypatch):
    monkeypatch.setattr(server.links, "available", lambda: True)
    status, answer = client.ask("link", link="https://example.com/v", allowed=False)
    assert status == 400 and "may download" in answer["error"]
    status, answer = client.ask("link", link="file:///etc/passwd", allowed=True)
    assert status == 400 and "https://" in answer["error"]
