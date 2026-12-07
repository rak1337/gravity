#!/usr/bin/env bash
# Build the lab inside Cloudflare Workers Builds: ./scripts/cloudflare-build.sh
# The Cloudflare build image has Node but no Rust, so install the toolchain pinned
# in rust-toolchain.toml first. Locally, an existing cargo is used as is.
set -euo pipefail
cd "$(dirname "$0")/.."
if ! command -v cargo >/dev/null 2>&1; then
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain none
  # shellcheck disable=SC1091
  . "$HOME/.cargo/env"
fi
rustup show active-toolchain || rustup toolchain install
npm ci
npm run build
