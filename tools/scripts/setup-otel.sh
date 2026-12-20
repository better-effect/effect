#!/usr/bin/env bash
# setup-otel.sh runs the setup-otel tool of ze-factory/adapters/telemetry (TypeScript, on better-effect).
#
#   bash tools/scripts/setup-otel.sh             install or update (idempotent)
#   bash tools/scripts/setup-otel.sh --check     check only, change nothing
#   bash tools/scripts/setup-otel.sh --uninstall remove the service, the binary and the harness settings
#
# It needs Node 24 and the installed workspace (pnpm install).
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
command -v node >/dev/null || { echo "node is required (the toolchain pins Node 24)" >&2; exit 2; }
exec node --conditions=@better-effect/source "$ROOT/ze-factory/adapters/telemetry/src/setup-main.ts" "$@"
