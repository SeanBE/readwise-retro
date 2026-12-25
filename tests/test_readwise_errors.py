"""Property tests: whatever Readwise answers, the UI gets a usable JSON message."""

import io
import json
import re
from email.utils import format_datetime

import pytest
from hypothesis import example, given, settings
from hypothesis import strategies as st
from requests.adapters import HTTPAdapter
from test_api import call
from urllib3 import HTTPResponse

import api

# Includes 1xx and 3xx, which requests' own `Response.ok` accepts.
non_2xx = st.integers(100, 599).filter(lambda s: not 200 <= s <= 299)
statuses_2xx = st.integers(200, 299)

retry_afters = st.one_of(
    st.none(),
    st.integers(min_value=0).map(str),
    st.datetimes().map(format_datetime),
    # What http.client can hand over: latin-1 without control characters.
    st.text(st.characters(codec="latin-1", exclude_categories=["Cc"])),
)

bodies = st.one_of(
    st.just(("application/json", b"")),
    st.dictionaries(st.text(), st.text() | st.integers() | st.none()).map(
        lambda d: ("application/json", json.dumps(d).encode())
    ),
    st.text().map(lambda t: ("text/html", f"<html><body>{t}</body></html>".encode())),
    st.binary().map(lambda b: ("application/octet-stream", b)),
)


def has_body(status):
    """HTTP forbids a body for these, and http.client drops one that's sent anyway."""
    return status >= 200 and status not in (204, 304)


class CannedAdapter(HTTPAdapter):
    """Answers every request with `canned` instead of opening a connection."""

    canned = None

    def send(self, request, **kwargs):
        status, retry_after, (content_type, body) = self.canned
        if not has_body(status):
            body = b""
        headers = {"Content-Type": content_type}
        if retry_after is not None:
            headers["Retry-After"] = retry_after
        raw = HTTPResponse(io.BytesIO(body), headers, status, preload_content=False)
        return self.build_response(request, raw)


@pytest.fixture(scope="module")
def upstream():
    adapter = CannedAdapter()
    api.session.mount(api.READWISE_API, adapter)
    yield adapter
    del api.session.adapters[api.READWISE_API]


def assert_usable_error(status, body, retry_after):
    assert 400 <= status <= 599
    assert status != 500  # reserved for bugs in this app
    assert set(body) == {"message"}
    message = body["message"]
    assert isinstance(message, str) and message

    value = (retry_after or "").strip()
    if status == 429:
        wait = f"in {value} seconds" if re.fullmatch("[0-9]+", value) else "in a minute"
        assert message == f"Readwise rate limit hit. Try again {wait}."
    else:
        # Nothing but 429 has a reason to mention waiting.
        assert "Try again" not in message


@settings(deadline=None)
@given(status=non_2xx, retry_after=retry_afters, body=bodies)
@example(status=304, retry_after=None, body=("text/html", b""))
@example(status=429, retry_after=None, body=("text/html", b""))
@example(status=429, retry_after="30", body=("text/html", b""))
@example(status=429, retry_after="Fri, 25 Dec 2026 10:00:00 GMT", body=("text/html", b""))
@example(status=429, retry_after="²", body=("text/html", b""))
def test_non_2xx_becomes_a_json_message(upstream, status, retry_after, body):
    upstream.canned = status, retry_after, body
    assert_usable_error(*call("GET", "/api/articles"), retry_after)
    result = call("DELETE", "/api/articles/a1")
    if status == 404:
        assert result == (200, {})  # already out of the inbox
    else:
        assert_usable_error(*result, retry_after)
    if status == 429:
        assert result[0] == 429


@settings(deadline=None)
@given(status=statuses_2xx, retry_after=retry_afters, body=bodies)
def test_2xx_passes_through(upstream, status, retry_after, body):
    upstream.canned = status, retry_after, body
    rv = api.readwise("GET", "/list/")
    assert (rv.status_code, rv.content) == (status, body[1] if has_body(status) else b"")
