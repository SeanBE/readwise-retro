# Changelog

## 2026-12-06

### Docker and backend modernization

- Upgraded base images to `node:24-alpine` and `python:3.14-slim`, and bumped Python dependencies (`bottle` 0.13, `requests` 2.34, `cheroot` 11).
- Container now runs as a non-root user, has a `HEALTHCHECK` against the new `/api/health` endpoint, and logs unbuffered.
- The app exits with a clear message when `READWISE_TOKEN` is missing.
- Readwise errors are surfaced to the UI as readable messages, including rate limiting (429), invalid tokens and network failures. Archive failures now report an error instead of an empty response.
- Removed the leftover Pocket `X-Accept` header and added request timeouts.
- Dropped Docker Hub references; the image is now built locally.
- Fixed the UI hanging on "Loading..." when the API returned a non-JSON response (e.g. a proxy error page); it now shows the blocking error with Retry.
- Article IDs are validated before being sent to Readwise.
- Archiving an article that Readwise no longer has (already archived or deleted elsewhere) is treated as success.
- Clearer error messages: 403 no longer blames the token, other upstream failures return 502, and a `Retry-After` date no longer produces "Try again in <date> seconds".
- Malformed Readwise items are skipped instead of failing the whole list.
- Replaced the deprecated Bottle sub-app mount with a single app that returns JSON errors under `/api/`.

## 2026-02-22

### Improved error handling UX

- Replaced modal error dialog with an inline error state inside the links box. When the API fails, all article links are hidden and replaced with the error message and a Retry button.
- Articles are now restored to the list when an archive call fails, preventing "lost" articles that reappear on next load.
- Removed automatic re-fetching when the article list empties. Articles are fetched once on page load only, fixing a race condition where the last article click would trigger a re-fetch before the archive call completed.
- Removed the article limit UI — the backend never respected the limit parameter.
