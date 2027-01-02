# Every task for this repo: setup, dev, CI checks and deploying the container. `just` lists them.

# Ports default to 8080 (api), 5173 (vite), 8765 (fake); a busy default is swapped for a free
# port. Set one explicitly to require it: just api_port=8180 dev scenario=ok
api_port := ""
vite_port := ""
fake_port := ""
python := "3.14"

# Deploy settings: just deploy_port=4000 deploy
image := "readwise-retro"
container := "readwise-retro"
deploy_port := "3210"
env_file := ".env"

# List the recipes
default:
    @just --list --unsorted

# Safe to rerun, e.g. after every pull: git hooks, frontend packages, Python and its tools
[group('setup')]
setup: _node_modules
    #!/usr/bin/env bash
    set -euo pipefail
    for tool in uv npm; do
        command -v $tool >/dev/null || { echo "$tool not found; see README" >&2; exit 1; }
    done
    # The hooks setting is shared by all worktrees of this clone.
    git config core.hooksPath .githooks
    # Download Python and the tools the recipes use into uv's cache, so the first run is quick.
    uvx --python {{python}} --with-requirements requirements-dev.txt pytest --version >/dev/null
    uv run --no-project --python {{python}} --with-requirements requirements.txt python -c '' >/dev/null
    uvx ruff --version >/dev/null
    echo "==> setup done: hooks on, frontend packages match package-lock.json, Python tools cached"

# Reinstall the frontend packages from package-lock.json, even if they look current
[group('setup')]
install:
    cd frontend && npm ci && cp package-lock.json node_modules/.installed-package-lock.json

# Recipes that need the frontend packages depend on this: it installs them when they're
# missing or were installed from a different package-lock.json (e.g. before a pull).
_node_modules:
    @cmp -s frontend/package-lock.json frontend/node_modules/.installed-package-lock.json || just install

# Run every check CI runs
[group('check')]
check: lint typecheck test test-frontend build

# Python tests (pytest); extra args are passed on
[group('check')]
test *args:
    uvx --python {{python}} --with-requirements requirements-dev.txt pytest {{args}}

# Frontend tests (vitest)
[group('check')]
test-frontend: _node_modules
    cd frontend && npm test

# Ruff, ESLint and Prettier, without changing files
[group('check')]
lint: _node_modules
    uvx ruff check .
    uvx ruff format --check .
    cd frontend && npm run lint

# TypeScript
[group('check')]
typecheck: _node_modules
    cd frontend && npm run typecheck

# Vite build of the frontend
[group('check')]
build: _node_modules
    cd frontend && npx vite build

# Fix what the formatters can fix
[group('check')]
fmt: _node_modules
    uvx ruff check --fix .
    uvx ruff format .
    cd frontend && npm run format

# Scenarios: ok, empty, html-500, rate-limit, unauthorized, archive-404, archive-500, timeout,
# malformed-items, library. `just dev rate-limit` or `just dev scenario=rate-limit`.
[doc('Fake Readwise + api.py + Vite; prints the UI URL')]
[group('dev')]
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
[group('dev')]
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
[doc('Click the first article in headless Chromium; saves artifacts/<scenario>/')]
[group('dev')]
evidence scenario="ok" *flags: _node_modules
    #!/usr/bin/env bash
    set -euo pipefail
    scenario="{{scenario}}"; scenario="${scenario#scenario=}"
    cd frontend
    [[ " {{flags}} " == *" --no-browser "* ]] || npx playwright install --only-shell chromium
    exec node evidence.js "$scenario" {{flags}}

# Build the Docker image
[group('deploy')]
build-image:
    docker build -t {{image}} .

# Stop and remove the container
[group('deploy')]
stop:
    -@docker rm -f {{container}} 2>/dev/null

# The container restarts automatically unless stopped.
[doc('Build the image from the current code and (re)start the container; safe to rerun')]
[group('deploy')]
deploy: _env_file build-image stop
    docker run -d --name {{container}} --restart unless-stopped \
        -p 127.0.0.1:{{deploy_port}}:8080 --env-file {{env_file}} {{image}}

# Checked first, so a missing token never leaves you with the old container stopped
_env_file:
    @test -f {{env_file}} || { echo "{{env_file}} not found; create it with READWISE_TOKEN=..." >&2; exit 1; }

# Follow the container's logs
[group('deploy')]
logs:
    docker logs -f {{container}}

# Show the container's status and health
[group('deploy')]
status:
    @docker ps -a --filter name=^{{container}}$ --format '{{{{.Names}}  {{{{.Status}}  {{{{.Ports}}'
