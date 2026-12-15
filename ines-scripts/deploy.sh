#!/bin/bash
# Load an image tar and (re)start the app container. Run on the server, from the
# folder that holds app-image-tars/ (see SERVER_MIGRATION.md).
#
#   ./deploy.sh <version>
#
# Optional environment variables:
#   CONTAINER_ENGINE  podman (default) or docker
#   SUDO              command prefix for the engine; default "sudo". Set SUDO= for rootless podman.
#   HOST_PORT         host port the web server proxies to; default 8085
#   BIND_ADDR         host address to bind; default 0.0.0.0. Use 127.0.0.1 when the reverse proxy
#                     runs on this same server, so the port is not reachable from outside.

# Variables
IMAGE_NAME="ines-website-app"
VERSION=$1
TAR_FILE="./app-image-tars/${IMAGE_NAME}-${VERSION}.tar"
CONTAINER_NAME="ines-playground"
ENGINE="${CONTAINER_ENGINE:-podman}"
SUDO="${SUDO-sudo}"
HOST_PORT="${HOST_PORT:-8085}"
BIND_ADDR="${BIND_ADDR:-0.0.0.0}"

if [ -z "$VERSION" ]; then
    echo "Usage: $0 <version>"
    exit 1
fi

# Check if the TAR file exists
if [ ! -f "$TAR_FILE" ]; then
    echo "Error: Image file $TAR_FILE does not exist."
    exit 1
fi

# Load the image
echo "Loading image from $TAR_FILE with $ENGINE..."
$SUDO $ENGINE load < "$TAR_FILE" || exit 1

# podman names loaded images localhost/<name>; docker keeps <name>. Find whichever exists.
IMAGE_REF="$IMAGE_NAME:$VERSION"
if ! $SUDO $ENGINE image inspect "$IMAGE_REF" >/dev/null 2>&1; then
    IMAGE_REF="localhost/$IMAGE_NAME:$VERSION"
fi

# Stop and remove the old container (if running)
echo "Stopping and removing old container..."
$SUDO $ENGINE stop $CONTAINER_NAME 2>/dev/null || true
$SUDO $ENGINE rm $CONTAINER_NAME 2>/dev/null || true

# Run the new container. --restart=always only brings it back after a reboot if the
# engine's restart service is enabled (see SERVER_MIGRATION.md, "Survive reboots").
echo "Starting new container with version $VERSION on ${BIND_ADDR}:${HOST_PORT}..."
$SUDO $ENGINE run -d --restart=always -p "${BIND_ADDR}:${HOST_PORT}:80" --name $CONTAINER_NAME "$IMAGE_REF" || exit 1

echo "Deployment complete. Current version: $VERSION"

echo "$(date +'%Y-%m-%d--%H:%M:%S') $VERSION" >> "./versions.log"
