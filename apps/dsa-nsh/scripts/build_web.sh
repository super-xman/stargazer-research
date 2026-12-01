#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
REPO_ROOT="$(cd "${APP_DIR}/../.." && pwd)"
STAGE_DIR="${APP_DIR}/.nsh/out/web-stage"
STATIC_DIR="${REPO_ROOT}/static"

export PATH="$HOME/.local/bin:$PATH"

rm -rf "${STAGE_DIR}"
mkdir -p "${STAGE_DIR}"

echo "[dsa-nsh] Type-checking and running headless tests..."
(cd "${APP_DIR}" && nsh check && nsh test)

echo "[dsa-nsh] Packaging Web bundle..."
(cd "${APP_DIR}" && nsh package --target web -o "${STAGE_DIR}")

BUNDLE_DIR="${STAGE_DIR}/观星投研"
if [ ! -f "${BUNDLE_DIR}/index.html" ]; then
  echo "[dsa-nsh] Error: index.html not found in ${BUNDLE_DIR}" >&2
  exit 1
fi

echo "[dsa-nsh] Syncing Web bundle to ${STATIC_DIR}..."
rm -rf "${STATIC_DIR}"
mkdir -p "${STATIC_DIR}"
cp -R "${BUNDLE_DIR}/." "${STATIC_DIR}/"

echo "[dsa-nsh] Done! Web UI deployed to ${STATIC_DIR}"
