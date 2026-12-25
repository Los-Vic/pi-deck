#!/usr/bin/env bash
set -euo pipefail

MODE="copy"
if [[ "${1:-}" == "--link" ]]; then
  MODE="link"
fi

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HERDR_MOD_DIR="${HOME}/.config/herdr-app/mods"
PI_EXT_DIR="${PI_CODING_AGENT_DIR:-${HOME}/.pi/agent}/extensions"

mkdir -p "$HERDR_MOD_DIR" "$PI_EXT_DIR"

install_dir() {
  local src="$1"
  local dst="$2"
  rm -rf "$dst"
  if [[ "$MODE" == "link" ]]; then
    ln -s "$src" "$dst"
    echo "Linked: $dst -> $src"
  else
    cp -R "$src" "$dst"
    echo "Copied: $src -> $dst"
  fi
}

install_dir "$REPO_DIR/mod/pi-deck" "$HERDR_MOD_DIR/pi-deck"
install_dir "$REPO_DIR/extension/pi-deck-bridge" "$PI_EXT_DIR/pi-deck-bridge"

echo ""
echo "Installed pi-deck ($MODE mode)."
echo "Next: add examples/layout-snippet.json into your Herdr layout sidebar (see README.md)."
