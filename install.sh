#!/usr/bin/env bash
set -euo pipefail

# Bootstrap installer for hiljaker/hzr-agent-config.
# Local:  ./install.sh [options]
# Remote: curl -fsSL https://raw.githubusercontent.com/hiljaker/hzr-agent-config/main/install.sh | bash -s -- [options]

REPOSITORY_SLUG="${HZR_REPO:-hiljaker/hzr-agent-config}"
REF="${HZR_REF:-main}"

need_node() {
  if ! command -v node >/dev/null 2>&1; then
    echo "Error: Node.js 22.20+ dibutuhkan. Pasang Node.js lalu jalankan ulang." >&2
    exit 1
  fi
  if ! node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=20)?0:1)' >/dev/null 2>&1; then
    echo "Error: Node.js $(node --version 2>/dev/null) terlalu lama; butuh 22.20+." >&2
    exit 1
  fi
}

SOURCE_PATH="${BASH_SOURCE[0]:-}"
if [[ -n "$SOURCE_PATH" && -f "$SOURCE_PATH" ]]; then
  SCRIPT_DIR="$(cd -- "$(dirname -- "$SOURCE_PATH")" && pwd)"
  if [[ -f "$SCRIPT_DIR/scripts/install.mjs" ]]; then
    need_node
    exec node "$SCRIPT_DIR/scripts/install.mjs" "$@"
  fi
fi

need_node
command -v curl >/dev/null 2>&1 || { echo "Error: curl dibutuhkan untuk instalasi remote." >&2; exit 1; }
command -v tar >/dev/null 2>&1 || { echo "Error: tar dibutuhkan untuk instalasi remote." >&2; exit 1; }

TMP_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/hzr-agent-config.XXXXXX")"
cleanup() {
  rm -rf "$TMP_ROOT"
}
trap cleanup EXIT INT TERM

ARCHIVE="$TMP_ROOT/repository.tar.gz"
URL="https://github.com/${REPOSITORY_SLUG}/archive/${REF}.tar.gz"
curl -fsSL "$URL" -o "$ARCHIVE"
tar -xzf "$ARCHIVE" -C "$TMP_ROOT"

REPO_ROOT=""
for candidate in "$TMP_ROOT"/*; do
  if [[ -d "$candidate" && -f "$candidate/scripts/install.mjs" ]]; then
    REPO_ROOT="$candidate"
    break
  fi
done
if [[ -z "$REPO_ROOT" ]]; then
  echo "Error: arsip repo tidak berisi scripts/install.mjs." >&2
  exit 1
fi

node "$REPO_ROOT/scripts/install.mjs" "$@"
