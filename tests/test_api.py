import io
import json
import os
import socket
import subprocess
import sys
import threading
from pathlib import Path
from wsgiref.util import setup_testing_defaults

import ports
import pytest
from fake_readwise import SCENARIOS, FakeReadwise

import api

ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture
def fake(request, monkeypatch):
    """Run dev/fake_readwise.py in-process with the scenario from @pytest.mark.parametrize."""
    server = FakeReadwise(("127.0.0.1", 0), request.param, delay=2)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    monkeypatch.setattr(api, "READWISE_API", server.url)
    monkeypatch.setattr(api, "REQUEST_TIMEOUT", 0.5)
    yield server
    server.shutdown()
    server.server_close()


def call(method, path):
    """Drive the Bottle app through WSGI; returns (status code, parsed JSON body)."""
    environ = {"REQUEST_METHOD": method, "PATH_INFO": path, "wsgi.input": io.BytesIO()}
    setup_testing_defaults(environ)
    status = []
    body = b"".join(api.app(environ, lambda s, headers, exc_info=None: status.append(s)))
    return int(status[0].split()[0]), json.loads(body)


ARTICLE_KEYS = {"id", "url", "title"}


def test_every_scenario_is_covered():
    tested = {"ok", "empty", "malformed-items", "archive-404", "archive-500"} | {
        s for s, *_ in ERROR_CASES
    }
    assert tested == set(SCENARIOS)


@pytest.mark.parametrize("fake", ["ok"], indirect=True)
def test_ok_lists_inbox(fake):
    status, body = call("GET", "/api/articles")
    assert status == 200
    assert len(body["articles"]) == 5
    assert all(set(a) == ARTICLE_KEYS for a in body["articles"])
    assert body["articles"][0] == {
        "id": "fake1",
        "url": "https://example.com/article-1",
        "title": "Fake article 1",
    }


@pytest.mark.parametrize("fake", ["ok"], indirect=True)
def test_ok_archive_removes_article(fake):
    assert call("DELETE", "/api/articles/fake3") == (200, {})
    status, body = call("GET", "/api/articles")
    assert status == 200
    assert [a["id"] for a in body["articles"]] == ["fake1", "fake2", "fake4", "fake5"]


@pytest.mark.parametrize("fake", ["empty"], indirect=True)
def test_empty_inbox(fake):
    assert call("GET", "/api/articles") == (200, {"articles": []})


@pytest.mark.parametrize("fake", ["malformed-items"], indirect=True)
def test_malformed_items_are_skipped(fake):
    status, body = call("GET", "/api/articles")
    assert status == 200
    assert body["articles"] == [
        # A null title falls back to the URL.
        {
            "id": "untitled",
            "url": "https://example.com/untitled",
            "title": "https://example.com/untitled",
        },
        {"id": "good", "url": "https://example.com/good", "title": "Good item"},
    ]


@pytest.mark.parametrize("fake", ["archive-404"], indirect=True)
def test_archive_404_counts_as_archived(fake):
    # Already archived elsewhere: out of the inbox either way, so the UI shouldn't show an error.
    assert call("DELETE", "/api/articles/fake1") == (200, {})


@pytest.mark.parametrize("fake", ["archive-500"], indirect=True)
def test_archive_failure_is_reported_and_keeps_the_article(fake):
    assert call("DELETE", "/api/articles/fake1") == (
        502,
        {"message": "Readwise returned an error (500)."},
    )
    status, body = call("GET", "/api/articles")
    assert (status, body["articles"][0]["id"]) == (200, "fake1")


@pytest.mark.parametrize("fake", ["ok"], indirect=True)
@pytest.mark.parametrize(
    "article_id",
    # WSGI passes UTF-8 paths as latin-1.
    ["fake1.json", "fake1/x", "../list", "fake1?x", "fäke".encode().decode("latin-1")],
)
def test_unsafe_ids_never_reach_readwise(fake, article_id, monkeypatch):
    # The id becomes part of a Readwise URL that gets a PATCH.
    monkeypatch.setattr(api, "readwise", lambda *a, **kw: pytest.fail("called Readwise"))
    status, body = call("DELETE", f"/api/articles/{article_id}")
    assert status in (404, 405)
    assert set(body) == {"message"}


ERROR_CASES = [
    ("html-500", 502, "Readwise returned an error (500)."),
    ("rate-limit", 429, "Readwise rate limit hit. Try again in 30 seconds."),
    ("unauthorized", 401, "Readwise rejected the token. Check READWISE_TOKEN."),
    ("timeout", 502, "Could not reach Readwise. Try again in a moment."),
]


@pytest.mark.parametrize(
    ("fake", "status", "message"), ERROR_CASES, indirect=["fake"], ids=[c[0] for c in ERROR_CASES]
)
@pytest.mark.parametrize(
    ("method", "path"), [("GET", "/api/articles"), ("DELETE", "/api/articles/fake1")]
)
def test_upstream_errors_become_json_messages(fake, status, message, method, path):
    assert call(method, path) == (status, {"message": message})


def test_unknown_api_route_is_json_404():
    # Falls through to the static-file route, but /api/* errors are still JSON.
    assert call("GET", "/api/nope") == (404, {"message": "File does not exist."})


def run_api(**env):
    clean = {k: v for k, v in os.environ.items() if k != "READWISE_TOKEN"}
    return subprocess.run(
        [sys.executable, *env.pop("args")],
        cwd=ROOT,
        env={**clean, **env},
        capture_output=True,
        text=True,
        timeout=30,
    )


def test_import_has_no_side_effects_without_token():
    assert run_api(args=["-c", "import api"]).returncode == 0


def test_running_without_token_fails_fast():
    proc = run_api(args=["api.py"])
    assert proc.returncode == 1
    assert "READWISE_TOKEN is not set" in proc.stderr


@pytest.fixture
def listener():
    """A port held by something else, like another worktree's Vite on 127.0.0.1."""
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        s.listen()
        yield s.getsockname()[1]


def test_ports_keep_free_default():
    port = ports.free_port([])
    assert ports.pick([(port, None)]) == [port]


def test_ports_replace_busy_default(listener):
    [chosen] = ports.pick([(listener, None)])
    assert chosen != listener
    assert not ports.is_busy(chosen)


def test_ports_never_hand_out_the_same_port_twice(listener):
    a, b = ports.pick([(listener, None), (listener, None)])
    assert len({a, b, listener}) == 3


def test_ports_explicit_busy_port_is_an_error(listener):
    with pytest.raises(SystemExit, match=f"port {listener} is already in use"):
        ports.pick([(8080, listener)])
