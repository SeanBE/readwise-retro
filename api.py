import json
import logging
import math
import os
import sys
from urllib.parse import urlsplit

import bottle
import requests

FRONTEND_DIST_DIR = "./frontend/dist"
# Overridable so dev and tests can point at dev/fake_readwise.py instead of the real inbox.
READWISE_API = os.environ.get("READWISE_API", "https://readwise.io/api/v3").rstrip("/")
REQUEST_TIMEOUT = float(os.environ.get("READWISE_TIMEOUT", "15"))  # seconds
# Loopback by default so a dev server isn't reachable from the network. The Docker image sets
# 0.0.0.0, because a container must listen on its own interface for -p to reach it.
HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8080"))
# The UI only triages the inbox ("new"): archive is the only way out, and back to "new" is
# how an archive is undone.
MOVE_LOCATIONS = ("new", "archive")
WORDS_PER_MINUTE = 238

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)

# Missing token is checked in __main__ rather than here so importing the module (tests) has no
# side effects; without it every Readwise call fails with 401.
READWISE_TOKEN = os.environ.get("READWISE_TOKEN", "").strip()

session = requests.Session()
if READWISE_TOKEN:
    session.headers.update({"Authorization": f"Token {READWISE_TOKEN}"})


class App(bottle.Bottle):
    """Bottle app that returns {"message": ...} JSON errors for /api/* requests."""

    def default_error_handler(self, res):
        if not bottle.request.path.startswith("/api/"):
            return super().default_error_handler(res)
        bottle.response.content_type = "application/json"
        return json.dumps({"message": res.body})


app = App()


@app.hook("after_request")
def log_request():
    req, res = bottle.request, bottle.response
    logger.info("%s %s (%s)", req.method, req.fullpath, res.status)


def readwise(method, path, **kwargs):
    """Call the Readwise API, converting failures into JSON HTTP errors."""
    try:
        rv = session.request(method, f"{READWISE_API}{path}", timeout=REQUEST_TIMEOUT, **kwargs)
    except requests.RequestException as exc:
        logger.warning("Readwise request failed: %s", exc)
        raise bottle.HTTPError(502, "Could not reach Readwise. Try again in a moment.") from exc

    # Not rv.ok, which is also true for 1xx and 3xx (e.g. a redirect without a Location).
    if 200 <= rv.status_code < 300:
        return rv

    logger.warning("Readwise %s %s -> %s: %s", method, path, rv.status_code, rv.text[:500])
    if rv.status_code == 429:
        # Retry-After may also be an HTTP-date; only quote it when it's a number of seconds.
        # isdecimal, because isdigit also accepts characters like "²".
        retry_after = rv.headers.get("Retry-After", "").strip()
        wait = f"in {retry_after} seconds" if retry_after.isdecimal() else "in a minute"
        raise bottle.HTTPError(429, f"Readwise rate limit hit. Try again {wait}.")
    if rv.status_code == 401:
        raise bottle.HTTPError(401, "Readwise rejected the token. Check READWISE_TOKEN.")
    if rv.status_code == 403:
        raise bottle.HTTPError(403, "Readwise denied access to this request (403).")
    if rv.status_code == 404:
        raise bottle.HTTPError(404, "Not found in Readwise.")
    # Anything else is an upstream failure, not a problem with this app's routes.
    raise bottle.HTTPError(502, f"Readwise returned an error ({rv.status_code}).")


@app.get("/api/health")
def health():
    return {"status": "ok"}


def move(article_id, location):
    try:
        readwise("PATCH", f"/update/{article_id}/", json={"location": location})
    except bottle.HTTPError as err:
        if err.status_code != 404 or location != "archive":
            raise
        # Already archived or deleted in another client: it's out of the inbox either way.
        logger.info("Article %s not found in Readwise; treating as archived", article_id)
    return {}


@app.patch("/api/articles/<article_id:re:[A-Za-z0-9_-]+>")
def move_article(article_id):
    body = bottle.request.json
    location = body.get("location") if isinstance(body, dict) else None
    if location not in MOVE_LOCATIONS:
        raise bottle.HTTPError(400, f"location must be one of {', '.join(MOVE_LOCATIONS)}.")
    return move(article_id, location)


@app.delete("/api/articles/<article_id:re:[A-Za-z0-9_-]+>")
def archive_article(article_id):
    return move(article_id, "archive")


def text(value):
    return value.strip() if isinstance(value, str) else ""


def is_number(value):
    # bool is an int, and Python reads NaN, Infinity and huge ints from JSON.
    return type(value) in (int, float) and abs(value) < 2**53


def hostname(url):
    try:
        return urlsplit(url).hostname or ""
    except ValueError:  # e.g. an unclosed IPv6 bracket
        return ""


def to_article(doc):
    """The subset of a Readwise document the UI shows, or None if it can't be opened."""
    if not isinstance(doc, dict):
        return None
    article_id, url = text(doc.get("id")), text(doc.get("source_url"))
    if not article_id or not url:
        return None
    if doc.get("parent_id"):  # highlights and notes belong to a document; they aren't one
        return None
    words, progress = doc.get("word_count"), doc.get("reading_progress")
    return {
        "id": article_id,
        "url": url,
        "title": text(doc.get("title")) or url,
        "site": text(doc.get("site_name")) or hostname(url),
        "author": text(doc.get("author")),
        "summary": text(doc.get("summary")),
        "minutes": math.ceil(words / WORDS_PER_MINUTE) if is_number(words) and words > 0 else None,
        "savedAt": text(doc.get("saved_at")) or text(doc.get("created_at")) or None,
        "progress": progress if is_number(progress) else 0,
    }


@app.get("/api/articles")
def get_articles():
    # Only the first page (up to 100 items) is fetched on purpose: the list endpoint is rate
    # limited to 20 requests/min. The UI gets the total so the rest isn't silently hidden.
    rv = readwise("GET", "/list/", params={"location": "new"})
    try:
        body = rv.json()
        docs = list(body["results"])
    except (ValueError, KeyError, TypeError) as exc:
        raise bottle.HTTPError(502, "Unexpected response from Readwise.") from exc

    articles = []
    for doc in docs:
        article = to_article(doc)
        if article is None:
            logger.warning("Skipping unusable Readwise item: %r", doc)
            continue
        articles.append(article)
    # Skipped items aren't left to triage, so they don't count.
    total = body.get("count")
    total = total if isinstance(total, int) else len(docs)
    return {"count": max(len(articles), total - (len(docs) - len(articles))), "articles": articles}


@app.get("/")
@app.get("/<filename:path>")
def serve_static(filename="index.html"):
    return bottle.static_file(filename, root=FRONTEND_DIST_DIR)


if __name__ == "__main__":
    if not READWISE_TOKEN:
        sys.exit(
            "READWISE_TOKEN is not set. Get one at https://readwise.io/access_token"
            " and pass it with --env READWISE_TOKEN=..."
        )
    logger.info("Using Readwise API at %s", READWISE_API)
    app.run(host=HOST, port=PORT, server="cheroot", quiet=False)
