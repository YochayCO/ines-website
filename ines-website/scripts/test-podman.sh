#!/bin/bash
# Build a self-contained image of the app and test it with podman only:
# no Node.js is needed on the host.
#
#   ./scripts/test-podman.sh          unit tests, then e2e tests against a fresh container
#   ./scripts/test-podman.sh unit     unit tests only (Vitest)
#   ./scripts/test-podman.sh e2e      build + run the container, then e2e tests (Playwright)
#   ./scripts/test-podman.sh serve    build + run the container at http://localhost:$PORT and leave it up
#   ./scripts/test-podman.sh stop     stop and remove the test container and network
#
# The image is built with VITE_BASE_URL=/ so it serves its own JS, CSS and survey
# data. The production image (build.sh) is unchanged and still loads everything
# from https://socsci5.tau.ac.il/playground/.
set -euo pipefail

cd "$(dirname "$0")/.."
export MSYS_NO_PATHCONV=1 # Git Bash on Windows: don't rewrite container paths

MODE=${1:-all}
PORT=${PORT:-8086}
IMAGE=ines-website-app:local-test
NETWORK=ines-test
APP_CONTAINER=ines-test-app
PLAYWRIGHT_IMAGE=mcr.microsoft.com/playwright:v1.66.0-noble # keep in step with @playwright/test
NODE_MODULES_VOLUME=ines-website-node-modules
SRC_DIR=$(pwd -W 2>/dev/null || pwd) # Windows path when running under Git Bash

run_in_node() {
    podman run --rm --init \
        -v "${SRC_DIR}:/app" \
        -v "${NODE_MODULES_VOLUME}:/app/node_modules" \
        -w /app \
        "$@"
}

install_deps() {
    echo "Installing dependencies (in a container volume)..."
    run_in_node "$PLAYWRIGHT_IMAGE" sh -c \
        'cmp -s package-lock.json node_modules/.ines-lock 2>/dev/null || { npm ci --no-audit --no-fund && cp package-lock.json node_modules/.ines-lock; }'
}

unit() {
    install_deps
    echo "Running unit tests..."
    run_in_node "$PLAYWRIGHT_IMAGE" npx vitest run
}

stop_app() {
    podman rm -f "$APP_CONTAINER" >/dev/null 2>&1 || true
}

start_app() {
    echo "Building $IMAGE..."
    podman build --build-arg VITE_BASE_URL=/ -t "$IMAGE" .
    podman network exists "$NETWORK" || podman network create "$NETWORK" >/dev/null
    stop_app
    echo "Starting $APP_CONTAINER at http://localhost:${PORT}..."
    podman run -d --name "$APP_CONTAINER" --network "$NETWORK" -p "${PORT}:80" "$IMAGE" >/dev/null
    for _ in $(seq 1 30); do
        curl -fs "http://localhost:${PORT}/" >/dev/null && return 0
        sleep 1
    done
    echo "The app container did not answer on port ${PORT}" >&2
    podman logs "$APP_CONTAINER" >&2
    exit 1
}

e2e() {
    install_deps
    start_app
    echo "Running e2e tests..."
    run_in_node --network "$NETWORK" --ipc=host \
        -e CI=1 -e E2E_BASE_URL="http://${APP_CONTAINER}" \
        "$PLAYWRIGHT_IMAGE" npx playwright test
}

case "$MODE" in
    unit) unit ;;
    e2e) e2e ;;
    all) unit && e2e ;;
    serve) start_app && echo "Open http://localhost:${PORT} (stop with: $0 stop)" ;;
    stop) stop_app && (podman network rm "$NETWORK" >/dev/null 2>&1 || true) ;;
    *) echo "Usage: $0 [all|unit|e2e|serve|stop]" >&2; exit 1 ;;
esac
