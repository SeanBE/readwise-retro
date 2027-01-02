# readwise-retro

Instructions for coding agents (Claude Code reads them through `CLAUDE.md`, which imports this file).

All tasks go through the `justfile`: before installing, building, running, testing or deploying anything, read it (`just --list`) and use its recipes rather than running the tools by hand. If something you need isn't a recipe, add one.

- Setup, also after a pull: `just setup`. It's safe to rerun: it turns on the git hooks, reinstalls the frontend packages when `package-lock.json` changed, and caches Python and its tools (Python deps are never installed with pip; the recipes run them through uv). `just install` forces a reinstall.
- Run locally: `just dev scenario=ok`; it prints the UI URL (5173, or a free port if that's busy). It starts `dev/fake_readwise.py`, `api.py` and Vite.
  Scenarios: ok, empty, html-500, rate-limit, unauthorized, archive-404, archive-500, timeout, malformed-items, library. Backend only: `just api scenario=X`.
  Busy default ports are swapped for free ones; `just api_port=N dev ...` requires a specific port.
- See what the UI does: `just evidence scenario=X` clicks the first article in headless Chromium and saves `artifacts/X/{screenshot.png,api.json}`.
- Before committing: `just check` (ruff, eslint, prettier, tsc, pytest, vitest, vite build; CI runs the same).
- Never use the real READWISE_TOKEN or the real Readwise API in development: opening an article archives it for real. Don't read `.env`.
- Deploying the container: `just deploy` (also `just logs`, `just status`, `just stop`; see README).

Feature map:
- UI state transitions: `frontend/src/state.ts` (reducer); every /api call: `frontend/src/api.ts`
- Screens and error states: `frontend/src/components/screens.tsx`; Readwise failure → message mapping in `api.py:readwise()`
- Article list: `api.py:get_articles`, `to_article` → `api.ts:fetchInbox`
- Archive and undo: `state.ts` decides what to send (`Move`), `App.tsx` sends it → `api.py:move_article`
- Keys: `App.tsx` (`keys` for the hints and help, `actions` for the key presses)
- How tests read and operate the UI: `frontend/src/testing.tsx`; adapt it when wording or controls change, not the tests that use it
