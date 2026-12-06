import json
import logging
import os
import sys

import bottle
import requests

FRONTEND_DIST_DIR = "./frontend/dist"
READWISE_API = "https://readwise.io/api/v3"
REQUEST_TIMEOUT = 15  # seconds
PORT = int(os.environ.get("PORT", "8080"))

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)

READWISE_TOKEN = os.environ.get("READWISE_TOKEN", "").strip()
if not READWISE_TOKEN:
    sys.exit("READWISE_TOKEN is not set. Get one at https://readwise.io/access_token and pass it with --env READWISE_TOKEN=...")

session = requests.Session()
session.headers.update({"Authorization": f"Token {READWISE_TOKEN}"})


class JSONErrorBottle(bottle.Bottle):
    """Bottle app whose errors are returned as {"message": ...} JSON."""

    def default_error_handler(self, res):
        bottle.response.content_type = "application/json"
        return json.dumps({"message": res.body})


def readwise(method, path, **kwargs):
    """Call the Readwise API, converting failures into JSON HTTP errors."""
    try:
        rv = session.request(method, f"{READWISE_API}{path}", timeout=REQUEST_TIMEOUT, **kwargs)
    except requests.RequestException as exc:
        logger.warning("Readwise request failed: %s", exc)
        raise bottle.HTTPError(502, "Could not reach Readwise. Try again in a moment.")

    if rv.status_code == 429:
        retry_after = rv.headers.get("Retry-After", "a few")
        raise bottle.HTTPError(429, f"Readwise rate limit hit. Try again in {retry_after} seconds.")
    if rv.status_code in (401, 403):
        raise bottle.HTTPError(rv.status_code, "Readwise rejected the token. Check READWISE_TOKEN.")
    if not rv.ok:
        logger.warning("Readwise %s %s -> %s: %s", method, path, rv.status_code, rv.text[:500])
        raise bottle.HTTPError(rv.status_code, f"Readwise returned an error ({rv.status_code}).")
    return rv


app = bottle.Bottle()
api = JSONErrorBottle()


@app.hook("after_request")
def log_request():
    req, res = bottle.request, bottle.response
    logger.info("%s %s (%s)", req.method, req.fullpath, res.status)


@api.get("/health")
def health():
    return {"status": "ok"}


@api.delete("/articles/<article_id>")
def archive_article(article_id):
    readwise("PATCH", f"/update/{article_id}/", json={"location": "archive"})
    return {}


@api.get("/articles")
def get_articles():
    # Only the first page (up to 100 items) is fetched on purpose: the UI shows a
    # handful of links, and the list endpoint is rate limited to 20 requests/min.
    rv = readwise("GET", "/list/", params={"location": "new"})
    try:
        items = list(rv.json()["results"])
    except (ValueError, KeyError, TypeError):
        raise bottle.HTTPError(502, "Unexpected response from Readwise.")

    return {"articles": [
        {
            "id": obj["id"],
            "url": obj["source_url"],
            "title": obj["title"] or obj["source_url"],
            "excerpt": "",
        }
        for obj in items
    ]}


# Mount the API before the catch-all static route so /api/* is never served as a file.
app.mount("/api", api)


@app.get("/")
@app.get("/<filename:path>")
def serve_static(filename="index.html"):
    return bottle.static_file(filename, root=FRONTEND_DIST_DIR)


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=PORT, server="cheroot", quiet=False)
