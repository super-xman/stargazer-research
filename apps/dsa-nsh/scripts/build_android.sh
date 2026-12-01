#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
OUT_DIR="${APP_DIR}/.nsh/out/android"

export PATH="$HOME/.local/bin:$PATH"

if [ -z "${ANDROID_HOME:-}" ] && [ -z "${ANDROID_SDK_ROOT:-}" ] && [ ! -d "$HOME/Library/Android/sdk" ]; then
  echo "[dsa-nsh] Android SDK not detected (ANDROID_HOME / ANDROID_SDK_ROOT not set)." >&2
  echo "[dsa-nsh] Please install Android SDK (platforms;android-35, build-tools, platform-tools) and set ANDROID_HOME." >&2
  exit 1
fi

echo "[dsa-nsh] Type-checking and running headless tests..."
(cd "${APP_DIR}" && nsh check && nsh test)

echo "[dsa-nsh] Packaging Android APK..."
mkdir -p "${OUT_DIR}"
(cd "${APP_DIR}" && nsh package --target android -o "${OUT_DIR}" "$@")

echo "[dsa-nsh] Android build artifacts written to ${OUT_DIR}"
