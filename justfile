# Dev and CI tasks. Deploying the container is in the Makefile.

# Ports default to 8080 (api), 5173 (vite), 8765 (fake); a busy default is swapped for a free
# port. Set one explicitly to require it: just api_port=8180 dev scenario=ok
api_port := ""
vite_port := ""
fake_port := ""
python := "3.14"

# Run every check CI runs
check: lint typecheck test test-frontend build

# Once per clone: turn on the git hooks (the setting is shared by all its worktrees)
setup:
    git config core.hooksPath .githooks

test *args:
    uvx --python {{python}} --with-requirements requirements-dev.txt pytest {{args}}

test-frontend: _node_modules
    cd frontend && npm test

lint: _node_modules
    uvx ruff check .
    uvx ruff format --check .
    cd frontend && npm run lint

typecheck: _node_modules
    cd frontend && npm run typecheck

build: _node_modules
    cd frontend && npx vite build

# Fix what the formatters can fix
fmt: _node_modules
    uvx ruff check --fix .
    uvx ruff format .
    cd frontend && npm run format

_node_modules:
    @[ -d frontend/node_modules ] || (cd frontend && npm ci)

# Fake Readwise + api.py + Vite. Scenarios: ok, empty, html-500, rate-limit, unauthorized,
# archive-404, archive-500, timeout, malformed-items, library. `just dev rate-limit` or `just dev scenario=rate-limit`.
dev scenario="ok": _node_modules
    #!/usr/bin/env bash
    set -euo pipefail
    scenario="{{scenario}}"; scenario="${scenario#scenario=}"
    ports=$(python3 dev/ports.py 8080={{api_port}} 5173={{vite_port}} 8765={{fake_port}})
    read -r api vite fake <<<"$ports"
    trap 'kill $(jobs -p) 2>/dev/null' EXIT
    just api_port=$api fake_port=$fake api "$scenario" &
    backend=$!
    # Start Vite only once our API answers, so its /api proxy can't reach anything else.
    until (exec 3<>/dev/tcp/127.0.0.1/$api) 2>/dev/null; do
        kill -0 $backend 2>/dev/null || { echo "API failed to start" >&2; exit 1; }
        sleep 0.2
    done
    echo
    echo "==> readwise-retro dev (scenario=$scenario): http://127.0.0.1:$vite/"
    echo "    api :$api  fake Readwise :$fake"
    echo
    cd frontend && API_PORT=$api npx vite --host 127.0.0.1 --port $vite --strictPort

# Fake Readwise + api.py only (never the real Readwise or token)
api scenario="ok":
    #!/usr/bin/env bash
    set -euo pipefail
    scenario="{{scenario}}"; scenario="${scenario#scenario=}"
    ports=$(python3 dev/ports.py 8080={{api_port}} 8765={{fake_port}})
    read -r api fake <<<"$ports"
    trap 'kill $(jobs -p) 2>/dev/null' EXIT
    python3 dev/fake_readwise.py --scenario "$scenario" --port $fake &
    fake_pid=$!
    until (exec 3<>/dev/tcp/127.0.0.1/$fake) 2>/dev/null; do
        kill -0 $fake_pid 2>/dev/null || { echo "fake Readwise failed to start" >&2; exit 1; }
        sleep 0.1
    done
    echo "==> api: http://127.0.0.1:$api/api/articles (fake Readwise :$fake, scenario=$scenario)"
    READWISE_API=http://127.0.0.1:$fake READWISE_TOKEN=dev-fake-token READWISE_TIMEOUT=3 \
        PORT=$api uv run --no-project --python {{python}} --with-requirements requirements.txt \
        python api.py

# Drive a scenario in headless Chromium; saves artifacts/<scenario>/{screenshot.png,api.json}.
# --no-browser only checks that the dev loop starts, answers and stops (CI runs that).
evidence scenario="ok" *flags: _node_modules
    #!/usr/bin/env bash
    set -euo pipefail
    scenario="{{scenario}}"; scenario="${scenario#scenario=}"
    cd frontend
    [[ " {{flags}} " == *" --no-browser "* ]] || npx playwright install --only-shell chromium
    exec node evidence.js "$scenario" {{flags}}
