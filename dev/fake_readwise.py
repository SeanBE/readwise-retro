"""In-memory stand-in for the Readwise Reader API (stdlib only).

Implements the two endpoints api.py uses, GET /list/ and PATCH /update/<id>/, with a
scenario that decides how they behave:

    python dev/fake_readwise.py --scenario rate-limit --port 8765

Scenarios: ok, empty, html-500, rate-limit, unauthorized, archive-404, archive-500, timeout,
malformed-items, library. `ok` holds five inbox articles and archiving one really removes it;
the archive-* scenarios list the same five and only fail to archive. `library` is `ok` with the
varied, realistic documents in dev/fixtures.json.
"""

import argparse
import json
import os
import re
import threading
import time
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

SCENARIOS = (
    "ok",
    "empty",
    "html-500",
    "rate-limit",
    "unauthorized",
    "archive-404",
    "archive-500",
    "timeout",
    "malformed-items",
    "library",
)

# Longer than api.py's default REQUEST_TIMEOUT (15s), so `timeout` times out with defaults.
DEFAULT_DELAY = 20.0

FIXTURES = Path(__file__).with_name("fixtures.json")

UPDATE_PATH = re.compile(r"^/update/(?P<id>[^/]+)/$")


def days_ago(days):
    return (datetime.now(UTC) - timedelta(days=days)).isoformat()


def library():
    """dev/fixtures.json, where `saved_days_ago` keeps the ages the same over time."""
    docs = json.loads(FIXTURES.read_text())
    return [{**doc, "saved_at": days_ago(doc.pop("saved_days_ago"))} for doc in docs]


def sample_articles():
    inbox = [
        {
            "id": f"fake{i}",
            "source_url": f"https://example.com/article-{i}",
            "title": f"Fake article {i}",
            "site_name": "Example",
            "author": f"Author {i}",
            "summary": f"Summary {i}.",
            "word_count": 1000 * i,
            "reading_progress": 0,
            "saved_at": days_ago(i),
            "parent_id": None,
            "location": "new",
        }
        for i in range(1, 6)
    ]
    # Only returned to a client that forgets to ask for the inbox.
    elsewhere = [
        {
            "id": f"fake-{location}",
            "source_url": f"https://example.com/{location}",
            "title": f"Fake article in {location}",
            "location": location,
        }
        for location in ("later", "archive")
    ]
    return elsewhere[:1] + inbox + elsewhere[1:]


MALFORMED_ITEMS = [
    "not-a-dict",
    {"source_url": "https://example.com/no-id", "title": "Missing id"},
    {"id": "no-url", "title": "Missing source_url"},
    {"id": "untitled", "source_url": "https://example.com/untitled", "title": None},
    {"id": "good", "source_url": "https://example.com/good", "title": "Good item"},
]


class FakeReadwise(ThreadingHTTPServer):
    daemon_threads = True
    block_on_close = False

    def __init__(self, address, scenario="ok", delay=DEFAULT_DELAY):
        if scenario not in SCENARIOS:
            raise ValueError(f"unknown scenario {scenario!r}; pick one of {', '.join(SCENARIOS)}")
        super().__init__(address, Handler)
        self.scenario = scenario
        self.delay = delay
        self.lock = threading.Lock()
        self.articles = {"empty": list, "library": library}.get(scenario, sample_articles)()

    @property
    def url(self):
        host, port = self.server_address[:2]
        return f"http://{host}:{port}"


class Handler(BaseHTTPRequestHandler):
    server: FakeReadwise

    def log_message(self, format, *args):
        print(f"fake-readwise [{self.server.scenario}] {format % args}", flush=True)

    def send_json(self, status, body, headers=None):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(data)

    def scenario_failure(self):
        """Send the scenario's canned failure, if any. Returns True when a response was sent."""
        scenario = self.server.scenario
        auth = self.headers.get("Authorization", "")
        if scenario == "unauthorized" or not auth.startswith("Token ") or not auth[6:].strip():
            self.send_json(401, {"detail": "Invalid token."})
        elif scenario == "rate-limit":
            self.send_json(
                429,
                {"detail": "Request was throttled. Expected available in 30 seconds."},
                {"Retry-After": "30"},
            )
        elif scenario == "html-500":
            data = b"<html><body><h1>Server Error (500)</h1></body></html>"
            self.send_response(500)
            self.send_header("Content-Type", "text/html")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        elif scenario == "timeout":
            time.sleep(self.server.delay)
            self.send_json(504, {"detail": "Fake upstream timed out."})
        else:
            return False
        return True

    def do_GET(self):
        url = urlsplit(self.path)
        if url.path != "/list/":
            return self.send_json(404, {"detail": "Not found."})
        if self.scenario_failure():
            return
        if self.server.scenario == "malformed-items":
            results = MALFORMED_ITEMS
        else:
            location = parse_qs(url.query).get("location", [None])[0]
            with self.server.lock:
                results = [
                    a for a in self.server.articles if location is None or a["location"] == location
                ]
        self.send_json(200, {"count": len(results), "nextPageCursor": None, "results": results})

    def do_PATCH(self):
        match = UPDATE_PATH.match(urlsplit(self.path).path)
        if not match:
            return self.send_json(404, {"detail": "Not found."})
        length = int(self.headers.get("Content-Length") or 0)
        try:
            body = json.loads(self.rfile.read(length) or b"null")
        except ValueError:
            return self.send_json(400, {"detail": "Body is not JSON."})
        if self.scenario_failure():
            return
        location = body.get("location") if isinstance(body, dict) else None
        if location not in ("new", "later", "shortlist", "archive", "feed"):
            return self.send_json(400, {"detail": "Expected {'location': <a location>}."})
        if self.server.scenario == "archive-404":
            return self.send_json(404, {"detail": "Not found."})
        if self.server.scenario == "archive-500":
            return self.send_json(500, {"detail": "Internal error."})
        with self.server.lock:
            for article in self.server.articles:
                if article["id"] == match["id"]:
                    article["location"] = location
                    return self.send_json(200, article)
        self.send_json(404, {"detail": "Not found."})


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--scenario", default=os.environ.get("FAKE_READWISE_SCENARIO", "ok"), choices=SCENARIOS
    )
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=int(os.environ.get("FAKE_READWISE_PORT", 8765)))
    parser.add_argument(
        "--delay", type=float, default=DEFAULT_DELAY, help="seconds the timeout scenario stalls"
    )
    args = parser.parse_args()
    server = FakeReadwise((args.host, args.port), args.scenario, args.delay)
    print(f"fake-readwise: scenario={args.scenario} listening on {server.url}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
