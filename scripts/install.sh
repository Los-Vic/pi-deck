#!/usr/bin/env bash
set -euo pipefail

MODE="copy"
if [[ "${1:-}" == "--link" ]]; then
  MODE="link"
fi

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HERDR_MOD_DIR="${HOME}/.config/herdr-app/mods"
HERDR_THEMES_DIR="${HOME}/.config/herdr-app/themes"
PI_AGENT_DIR="${PI_CODING_AGENT_DIR:-${HOME}/.pi/agent}"
PI_EXT_DIR="${PI_AGENT_DIR}/extensions"
PI_THEMES_DIR="${PI_AGENT_DIR}/themes"

mkdir -p "$HERDR_MOD_DIR" "$HERDR_THEMES_DIR" "$PI_EXT_DIR" "$PI_THEMES_DIR"

install_dir() {
  local src="$1"
  local dst="$2"
  if [[ ! -L "$dst" && -e "$dst" && "$src" -ef "$dst" ]]; then
    echo "Skipped (same path): $dst"
    return 0
  fi
  rm -rf "$dst"
  if [[ "$MODE" == "link" ]]; then
    ln -s "$src" "$dst"
    echo "Linked: $dst -> $src"
  else
    cp -R "$src" "$dst"
    echo "Copied: $src -> $dst"
  fi
}

install_file() {
  local src="$1"
  local dst="$2"
  if [[ ! -L "$dst" && -e "$dst" && "$src" -ef "$dst" ]]; then
    echo "Skipped (same path): $dst"
    return 0
  fi
  rm -f "$dst"
  if [[ "$MODE" == "link" ]]; then
    ln -sf "$src" "$dst"
    echo "Linked: $dst -> $src"
  else
    cp -f "$src" "$dst"
    echo "Copied: $src -> $dst"
  fi
}

install_dir "$REPO_DIR/mod/pi-deck" "$HERDR_MOD_DIR/pi-deck"
install_dir "$REPO_DIR/extension/pi-deck-bridge" "$PI_EXT_DIR/pi-deck-bridge"
rm -f "$PI_THEMES_DIR/grays-cockpit.json" "$HERDR_THEMES_DIR/grays-cockpit.json" "$PI_THEMES_DIR/grays-platinum.json" "$HERDR_THEMES_DIR/grays-platinum.json"
install_file "$REPO_DIR/themes/grays-amethyst.json" "$PI_THEMES_DIR/grays-amethyst.json"
install_file "$REPO_DIR/themes/grays-vermilion.json" "$PI_THEMES_DIR/grays-vermilion.json"
install_file "$REPO_DIR/themes/herdr-grays-amethyst.json" "$HERDR_THEMES_DIR/grays-amethyst.json"
install_file "$REPO_DIR/themes/herdr-grays-vermilion.json" "$HERDR_THEMES_DIR/grays-vermilion.json"

echo ""
echo "Installed pi-deck ($MODE mode)."
echo "Next: add examples/layout-snippet.json into your Herdr layout sidebar (see README.md)."
