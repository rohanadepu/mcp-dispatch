#!/usr/bin/env bash
set -euo pipefail

repo_dir="$(cd "$(dirname "$0")/.." && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/mcp-dispatch.XXXXXXXX")"
trap 'rm -rf "$scratch"' EXIT

if [[ $# -eq 0 ]]; then
  cd "$repo_dir"
  npm pack --pack-destination "$scratch"
  artifacts=("$scratch"/mcp-dispatch-*.tgz)
  set -- "${artifacts[0]}"
fi

npm --prefix "$scratch" install --ignore-scripts --no-audit --no-fund "$1"
cp "$repo_dir/test/consumer.mts" "$scratch/consumer.mts"
"$repo_dir/node_modules/.bin/tsc" --strict --module nodenext "$scratch/consumer.mts"
node "$scratch/consumer.mjs"

npm --prefix "$scratch" install --ignore-scripts --no-audit --no-fund \
  @modelcontextprotocol/client@2.4.0 @modelcontextprotocol/server@2.4.0 zod@4.3.6
MCP_DISPATCH_EXAMPLE="$scratch/node_modules/mcp-dispatch/examples/observatory.mjs" \
  node --test "$repo_dir/test/example.test.mjs"
