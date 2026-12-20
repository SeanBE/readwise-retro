# readwise-retro

- Run locally: `just dev scenario=ok` (UI at http://localhost:5173). It starts `dev/fake_readwise.py`, `api.py` and Vite.
  Scenarios: ok, empty, html-500, rate-limit, unauthorized, archive-404, timeout, malformed-items. Backend only: `just api scenario=X`.
  Ports busy (another worktree)? `just api_port=8180 vite_port=5273 fake_port=8865 dev scenario=X`.
- Before committing: `just check` (ruff, eslint, prettier, tsc, pytest, vite build; CI runs the same).
- Never use the real READWISE_TOKEN or the real Readwise API in development: opening an article archives it for real. Don't read `.env`.
- Deploying the container: `make deploy` (see README).

Feature map:
- Error states: UI in `frontend/src/App.tsx`, Readwise failure → message mapping in `api.py:readwise()`
- Article list: `api.py:get_articles` → `App.tsx:fetchArticles`
- Archive on click: `api.py:archive_article` → `App.tsx:handleClick`
