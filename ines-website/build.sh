#!/bin/bash
# Build the production image, save it as a tar and copy it to the server.
# Run from ines-website/ (Git Bash on Windows). See SERVER_MIGRATION.md.
#
#   ./build.sh <version>
#
# Optional environment variables:
#   CONTAINER_ENGINE  podman (default) or docker
#   SERVER            ssh host or alias of the server; default "socsci" (from ~/.ssh/config)
#   REMOTE_PATH       folder on the server that receives the tar; default ~/app-image-tars
#   PLATFORM          image platform, e.g. linux/amd64 when building on an ARM machine for an x86_64 server

# Variables
SERVER="${SERVER:-socsci}"
REMOTE_PATH="${REMOTE_PATH:-~/app-image-tars}"
IMAGE_NAME="ines-website-app"
VERSION=$1
ENGINE="${CONTAINER_ENGINE:-podman}"

if [ -z "$VERSION" ]; then
    echo "Usage: $0 <version>"
    exit 1
fi

if [ ! -d public/surveys_data ] || [ -z "$(ls -A public/surveys_data 2>/dev/null)" ]; then
    echo "Error: public/surveys_data is empty. The survey CSVs are not in git; see SERVER_MIGRATION.md."
    exit 1
fi

if git rev-parse -q --verify "refs/tags/$VERSION" >/dev/null; then
    echo "Error: tag $VERSION already exists. Pick a new version."
    exit 1
fi

TAGGED_IMAGE_NAME="${IMAGE_NAME}:${VERSION}"
# Build and tag the image
echo "Building image with $ENGINE..."
$ENGINE build ${PLATFORM:+--platform "$PLATFORM"} -t $TAGGED_IMAGE_NAME . || exit 1

# Save the image to a tar file (docker-archive loads with both podman and docker)
TAR_FILE="${IMAGE_NAME}-${VERSION}.tar"
echo "Saving image to $TAR_FILE..."
if [ "$ENGINE" = "podman" ]; then
    podman save --format docker-archive -o $TAR_FILE $TAGGED_IMAGE_NAME || exit 1
else
    $ENGINE save -o $TAR_FILE $TAGGED_IMAGE_NAME || exit 1
fi
echo "Image saved to $TAR_FILE"

git tag $VERSION

# Move tar file to app-image-tars directory
mkdir -p ./app-image-tars
mv $TAR_FILE ./app-image-tars

# Transfer the image to the server
echo "Transferring $TAR_FILE to the server..."
scp ./app-image-tars/$TAR_FILE ${SERVER}:${REMOTE_PATH}/ || {
    echo "scp failed. Is the server reachable (VPN? port 22 open?) and does ${REMOTE_PATH} exist there?"
    exit 1
}

echo "Done. Go to the server and run: ./deploy.sh $VERSION"
