# Dev and CI tasks. Deploying the container is in the Makefile.

# Run every check CI runs
check: lint typecheck build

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
