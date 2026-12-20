# Dev and CI tasks. Deploying the container is in the Makefile.

# Ports are overridable for parallel worktrees: just api_port=8180 vite_port=5273 fake_port=8865 dev
api_port := "8080"
vite_port := "5173"
fake_port := "8765"
python := "3.14"

# Run every check CI runs
check: lint typecheck test build

test *args:
    uvx --python {{python}} --with-requirements requirements-dev.txt pytest {{args}}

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
# archive-404, timeout, malformed-items. `just dev rate-limit` or `just dev scenario=rate-limit`.
dev scenario="ok": _node_modules
    #!/usr/bin/env bash
    set -euo pipefail
    just _ports_free {{vite_port}} {{api_port}} {{fake_port}}
    trap 'kill $(jobs -p) 2>/dev/null' EXIT
    just api_port={{api_port}} fake_port={{fake_port}} api {{scenario}} &
    cd frontend && API_PORT={{api_port}} npx vite --port {{vite_port}} --strictPort

# Fake Readwise + api.py only (never the real Readwise or token)
api scenario="ok":
    #!/usr/bin/env bash
    set -euo pipefail
    scenario="{{scenario}}"; scenario="${scenario#scenario=}"
    just _ports_free {{api_port}} {{fake_port}}
    trap 'kill $(jobs -p) 2>/dev/null' EXIT
    python3 dev/fake_readwise.py --scenario "$scenario" --port {{fake_port}} &
    fake=$!
    until (exec 3<>/dev/tcp/127.0.0.1/{{fake_port}}) 2>/dev/null; do
        kill -0 $fake 2>/dev/null || { echo "fake Readwise failed to start" >&2; exit 1; }
        sleep 0.1
    done
    READWISE_API=http://127.0.0.1:{{fake_port}} READWISE_TOKEN=dev-fake-token READWISE_TIMEOUT=3 \
        PORT={{api_port}} uv run --no-project --python {{python}} --with-requirements requirements.txt \
        python api.py

# Refuse to start on a busy port: Vite's proxy would otherwise reach whatever already holds it
_ports_free +ports:
    #!/usr/bin/env bash
    for p in {{ports}}; do
        if (exec 3<>/dev/tcp/127.0.0.1/$p) 2>/dev/null; then
            echo "port $p is already in use (another worktree's dev server?)." >&2
            echo "Pick free ones: just api_port=8180 vite_port=5273 fake_port=8865 dev <scenario>" >&2
            exit 1
        fi
    done
