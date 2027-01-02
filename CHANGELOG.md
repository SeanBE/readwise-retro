# Changelog

## 2027-01-02

### Held keys

- Holding a key no longer repeats its action: `o`, `↵` and `e` archive one article per press, and `r` refreshes once. Only `j`/`k` and the arrow keys repeat.

### One task runner

- The Makefile is gone: deploying is `just deploy`, and `just logs`, `just status`, `just stop` and `just build-image` replace the other make targets. There's no separate `run`: `just deploy` is safe to rerun. Running `just` lists every recipe.
- CI runs once per pull request commit instead of twice (push and pull_request), and a newer push cancels the run it replaces. Branches without a PR are no longer checked in CI.
- Agent instructions moved from `CLAUDE.md` to `AGENTS.md`, so any coding agent picks them up; `CLAUDE.md` imports it.
- `just setup` is safe to rerun after every pull: besides the git hook it installs the frontend packages when `package-lock.json` changed and caches Python and its tools. Before, packages installed before a pull were kept and silently used.

## 2026-12-30

### Keyboard triage UI

- New terminal-style layout: amber phosphor theme, header with the inbox count, status bar with clickable key hints that stay visible while a message shows beneath them, and a help overlay (`?`).
- Keyboard controls: move with `j`/`k` and `g`/`G`, open in a new tab and archive with `o` (or `↵`), archive without opening (`e`), sort (`s`), refresh (`r`).
- Clicking a title archives the article however it's opened, so cmd-click (background tab) and middle-click work too.
- Every archive can be undone with `u`, including archiving by clicking a title.
- Each article shows its site, reading time, age, author and reading progress; the selected one also shows its summary. The status bar shows the item count, total reading time, and when only the first 100 of a larger list are shown.
- An "inbox zero" screen replaces the bare "No more articles." message, and a failed refresh no longer hides the list.
- API: `GET /api/articles` returns the extra fields and a total count; `PATCH /api/articles/<id>` with `{"location": "archive"}` archives and `"new"` restores, which is how undo works.
- The API listens on 127.0.0.1 unless `HOST` says otherwise, so `python api.py` is no longer reachable from the network. The Docker image sets `HOST=0.0.0.0` inside the container; `just deploy` still publishes it on 127.0.0.1 only.
- Replaced the outdated Pocket screenshot.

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
