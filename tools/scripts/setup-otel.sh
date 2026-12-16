#!/usr/bin/env bash
# setup-otel.sh: one local OpenTelemetry Collector per machine, and every agent harness sends to it.
# Issues: #3233 (design), #3235 (this script).
#
#   bash tools/scripts/setup-otel.sh             install or update (idempotent)
#   bash tools/scripts/setup-otel.sh --check     check only, change nothing
#   bash tools/scripts/setup-otel.sh --uninstall remove the service, the binary and the harness settings
#
# Nothing leaves the machine: the collector listens on 127.0.0.1 only and writes JSON lines
# to ~/.better-effect/otel/. The script never prints, stores or passes a token.
set -euo pipefail

OTELCOL_VERSION="0.167.0"
# sha256 of each release tarball, from its <tarball>.sha256 asset and the GitHub asset digest (14 Dec 2026).
otelcol_sha256() {
  case "$1" in
    darwin_arm64) echo "0b4da1f3a069c99d4c065ddead9247c8a10a85c10879b439231ff4057db1b798" ;;
    darwin_amd64) echo "9178fbdcd8ea5a1cad80bb5bfa9d5c979304967e5a76444bb540e439a562e788" ;;
    linux_arm64) echo "2d5c09d39b8bfb3d5d86c6d5646388ffbd59c08262129e1efa0e24a969ee14ad" ;;
    linux_amd64) echo "d18d46290e760f6bdd3bed1a5d867e3431609532f429976d70082f37418872b8" ;;
  esac
}
BASE="${BE_OTEL_HOME:-$HOME/.better-effect/otel}"
BIN_DIR="$BASE/bin"
BIN="$BIN_DIR/otelcol-contrib"
CONF="$BASE/config.yaml"
BACKUPS="$BASE/backups"
# The value of each setting before the first install, so the uninstall can give it back.
PRIOR="$BASE/prior.json"
PRIOR_CODEX="$BASE/prior-codex-otel.toml"
LABEL="dev.better-effect.otelcol"
# A span shorter than this is dropped, unless its status is an error. The short spans of OpenCode and of the T3 server
# were most of 2 GB an hour. A failed tool call is often short, and the reports count the failed calls.
MIN_SPAN_NANOS="${BE_OTEL_MIN_SPAN_NANOS:-100000000}"
GRPC="127.0.0.1:4317"
HTTP="127.0.0.1:4318"

CLAUDE_SETTINGS="$HOME/.claude/settings.json"
CODEX_CONFIG="${CODEX_HOME:-$HOME/.codex}/config.toml"
OPENCODE_DIR="$HOME/.config/opencode"
T3_SETTINGS="${T3_SETTINGS:-$HOME/.t3/userdata/settings.json}"

MODE="install"
case "${1:-}" in
  "") ;;
  --check) MODE="check" ;;
  --uninstall) MODE="uninstall" ;;
  -h|--help) sed -n '2,11p' "$0"; exit 0 ;;
  *) echo "unknown argument: $1" >&2; exit 2 ;;
esac

OS="$(uname -s)"
case "$OS" in
  Darwin) OS_NAME="darwin" ;;
  Linux) OS_NAME="linux" ;;
  *) echo "unsupported OS: $OS" >&2; exit 2 ;;
esac
case "$(uname -m)" in
  arm64|aarch64) ARCH="arm64" ;;
  x86_64|amd64) ARCH="amd64" ;;
  *) echo "unsupported CPU: $(uname -m)" >&2; exit 2 ;;
esac

command -v node >/dev/null || { echo "node is required (the toolchain pins Node 24)" >&2; exit 2; }

CHANGED=0
FAILED=0
say() { printf '%s\n' "$*"; }
changed() { CHANGED=1; say "changed: $*"; }
ok() { say "OK   $*"; }
bad() { FAILED=1; say "FAIL $*"; }
skip() { say "SKIP $*"; }
stamp() { date +%Y%m%d-%H%M%S; }

# Copy a file to the backup folder before its first change of this run.
backup() {
  local file="$1"
  [ -f "$file" ] || return 0
  mkdir -p "$BACKUPS"
  local name
  name="$(printf '%s' "$file" | sed "s|^$HOME/||; s|^\.||; s|/|__|g")"
  # The first backup is the file as it was before this script ever touched it.
  [ -f "$BACKUPS/$name.orig" ] || cp -p "$file" "$BACKUPS/$name.orig"
  cp -p "$file" "$BACKUPS/$name.$(stamp)"
}

# Write a file only when its content differs. Prints the change.
write_if_changed() {
  local file="$1" content="$2" what="$3"
  if [ -f "$file" ] && [ "$(cat "$file")" = "$content" ]; then return 0; fi
  backup "$file"
  mkdir -p "$(dirname "$file")"
  printf '%s\n' "$content" >"$file"
  changed "$what ($file)"
}

# ---------------------------------------------------------------- the JSON merges (Node)
MERGE_JS="$(mktemp -t setup-otel-merge.XXXXXX)"
trap 'rm -f "$MERGE_JS"' EXIT
cat >"$MERGE_JS" <<'JS'
// node merge.js <op> <file> [json-arg]
// Prints "same" or "changed". Writes only on a change. Reads JSONC (comments, trailing commas).
// SETUP_OTEL_PRIOR names a JSON file with the value of each key before the first install.
// A "-set" op records a key only once; an "-unset" op gives the value back when the key still
// holds the value of this script, so a later edit by a person stays.
const fs = require("node:fs");
const [op, file, arg] = process.argv.slice(2);
const priorFile = process.env.SETUP_OTEL_PRIOR;
const prior = priorFile && fs.existsSync(priorFile) ? JSON.parse(fs.readFileSync(priorFile, "utf8")) : {};
let priorChanged = false;
const remember = (section, key, holder) => {
  prior[section] ??= {};
  if (key in prior[section]) return;
  const had = holder !== undefined && holder !== null && Object.hasOwn(holder, key);
  prior[section][key] = had ? { had: true, value: holder[key] } : { had: false };
  priorChanged = true;
};
const recall = (section, key) => prior[section]?.[key];
const wasAbsent = (section, key) => recall(section, key)?.had === false;
const giveBack = (section, holder, key) => {
  const before = recall(section, key);
  if (before?.had) holder[key] = before.value;
  else delete holder[key];
};
const isEmpty = (value) => value !== undefined && Object.keys(value).length === 0;
const stripJsonc = (text) => {
  let out = "", i = 0, inStr = false;
  while (i < text.length) {
    const c = text[i], n = text[i + 1];
    if (inStr) { out += c; if (c === "\\") { out += n ?? ""; i += 2; continue; } if (c === '"') inStr = false; i++; continue; }
    if (c === '"') { inStr = true; out += c; i++; continue; }
    if (c === "/" && n === "/") { while (i < text.length && text[i] !== "\n") i++; continue; }
    if (c === "/" && n === "*") { i += 2; while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++; i += 2; continue; }
    out += c; i++;
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
};
const read = () => {
  if (!fs.existsSync(file)) return {};
  const raw = fs.readFileSync(file, "utf8");
  if (raw.trim() === "") return {};
  return JSON.parse(stripJsonc(raw));
};
const doc = read();
const before = JSON.stringify(doc);
const want = arg ? JSON.parse(arg) : {};
const mergeEnvList = (list, vars) => {
  const names = new Set(Object.keys(vars));
  const kept = (list ?? []).filter((e) => !names.has(e.name));
  return [...kept, ...Object.entries(vars).map(([name, value]) => ({ name, value, sensitive: false }))];
};
const envByName = (list) => Object.fromEntries((list ?? []).map((entry) => [entry.name, entry]));
// Remove the entries that still hold our value; give back an entry that was there before.
const unsetEnvList = (list, vars, section) =>
  (list ?? []).flatMap((entry) => {
    if (!(entry.name in vars) || entry.value !== vars[entry.name]) return [entry];
    const before = recall(section, entry.name);
    return before?.had ? [before.value] : [];
  });
const hasEnvList = (list, vars) =>
  Object.entries(vars).every(([name, value]) => (list ?? []).some((e) => e.name === name && e.value === value));
let result = "ok";
switch (op) {
  case "env-set":
    remember("claude", "env", doc);
    for (const k of Object.keys(want)) remember("claude.env", k, doc.env);
    doc.env = { ...(doc.env ?? {}), ...want };
    break;
  case "env-unset":
    if (doc.env) {
      for (const k of Object.keys(want)) if (doc.env[k] === want[k]) giveBack("claude.env", doc.env, k);
      if (isEmpty(doc.env) && recall("claude", "env")?.had !== true) delete doc.env;
    }
    break;
  case "env-has": result = Object.entries(want).every(([k, v]) => doc.env?.[k] === v) ? "ok" : "missing"; break;
  case "opencode-set":
    remember("opencode", "experimental", doc);
    remember("opencode.experimental", "openTelemetry", doc.experimental);
    doc.experimental = { ...(doc.experimental ?? {}), openTelemetry: true };
    break;
  case "opencode-unset":
    if (doc.experimental) {
      if (doc.experimental.openTelemetry === true) giveBack("opencode.experimental", doc.experimental, "openTelemetry");
      if (isEmpty(doc.experimental) && recall("opencode", "experimental")?.had !== true) delete doc.experimental;
    }
    break;
  case "opencode-has": result = doc.experimental?.openTelemetry === true ? "ok" : "missing"; break;
  // want = { observability: {...}, providers: { <instanceId>: { driver, env: {...} } } }
  case "t3-set":
    remember("t3", "observability", doc);
    remember("t3", "providerInstances", doc);
    for (const k of Object.keys(want.observability)) remember("t3.observability", k, doc.observability);
    doc.observability = { ...(doc.observability ?? {}), ...want.observability };
    doc.providerInstances ??= {};
    for (const [id, p] of Object.entries(want.providers)) {
      remember("t3.instances", id, doc.providerInstances);
      remember("t3.environment", id, doc.providerInstances[id]);
      const byName = envByName(doc.providerInstances[id]?.environment);
      for (const name of Object.keys(p.env)) remember(`t3.env.${id}`, name, byName);
      const cur = doc.providerInstances[id] ?? { driver: p.driver };
      cur.environment = mergeEnvList(cur.environment, p.env);
      doc.providerInstances[id] = cur;
    }
    break;
  case "t3-unset":
    if (doc.observability) {
      for (const k of Object.keys(want.observability)) if (doc.observability[k] === want.observability[k]) giveBack("t3.observability", doc.observability, k);
      if (isEmpty(doc.observability) && wasAbsent("t3", "observability")) delete doc.observability;
    }
    for (const [id, p] of Object.entries(want.providers)) {
      const cur = doc.providerInstances?.[id];
      if (!cur) continue;
      if (cur.environment) cur.environment = unsetEnvList(cur.environment, p.env, `t3.env.${id}`);
      if (cur.environment?.length === 0 && wasAbsent("t3.environment", id)) delete cur.environment;
      const onlyDriver = Object.keys(cur).every((k) => k === "driver");
      if (onlyDriver && wasAbsent("t3.instances", id)) delete doc.providerInstances[id];
    }
    if (isEmpty(doc.providerInstances) && wasAbsent("t3", "providerInstances")) delete doc.providerInstances;
    break;
  case "t3-has": {
    const missing = [];
    for (const [k, v] of Object.entries(want.observability)) if (doc.observability?.[k] !== v) missing.push(`observability.${k}`);
    for (const [id, p] of Object.entries(want.providers)) if (!hasEnvList(doc.providerInstances?.[id]?.environment, p.env)) missing.push(`providerInstances.${id}.environment`);
    result = missing.length === 0 ? "ok" : `missing ${missing.join(", ")}`;
    break;
  }
  default: console.error(`unknown op ${op}`); process.exit(2);
}
if (op.endsWith("-has")) { console.log(result); process.exit(0); }
if (priorChanged && priorFile) {
  fs.writeFileSync(priorFile, JSON.stringify(prior, null, 2) + "\n", { mode: 0o600 });
}
const after = JSON.stringify(doc);
if (after === before) { console.log("same"); process.exit(0); }
fs.mkdirSync(require("node:path").dirname(file), { recursive: true });
const tmp = `${file}.tmp-otel`;
fs.writeFileSync(tmp, JSON.stringify(doc, null, 2) + "\n");
fs.renameSync(tmp, file);
console.log("changed");
JS

merge() { SETUP_OTEL_PRIOR="$PRIOR" node "$MERGE_JS" "$@"; }

# Apply a JSON merge with a backup first. $1 op, $2 file, $3 arg, $4 label.
merge_json() {
  local op="$1" file="$2" arg="$3" what="$4" tmpcopy
  tmpcopy="$(mktemp -t setup-otel-copy.XXXXXX)"
  [ -f "$file" ] && cp -p "$file" "$tmpcopy"
  if [ "$(merge "$op" "$file" "$arg")" = "changed" ]; then
    if [ -s "$tmpcopy" ]; then
      mkdir -p "$BACKUPS"
      local name; name="$(printf '%s' "$file" | sed "s|^$HOME/||; s|^\.||; s|/|__|g")"
      [ -f "$BACKUPS/$name.orig" ] || cp -p "$tmpcopy" "$BACKUPS/$name.orig"
      cp -p "$tmpcopy" "$BACKUPS/$name.$(stamp)"
    fi
    changed "$what ($file)"
  fi
  rm -f "$tmpcopy"
}

# ---------------------------------------------------------------- what each harness gets
CLAUDE_ENV='{
  "CLAUDE_CODE_ENABLE_TELEMETRY": "1",
  "OTEL_LOGS_EXPORTER": "otlp",
  "OTEL_METRICS_EXPORTER": "otlp",
  "OTEL_EXPORTER_OTLP_PROTOCOL": "grpc",
  "OTEL_EXPORTER_OTLP_ENDPOINT": "http://127.0.0.1:4317",
  "OTEL_LOG_USER_PROMPTS": "1",
  "OTEL_LOG_TOOL_DETAILS": "1"
}'

# Grok reads environment variables only (gRPC did not work in 1.0.3, so HTTP).
GROK_ENV='{
  "GROK_EXTERNAL_OTEL": "1",
  "OTEL_LOGS_EXPORTER": "otlp",
  "OTEL_METRICS_EXPORTER": "otlp",
  "OTEL_EXPORTER_OTLP_PROTOCOL": "http/protobuf",
  "OTEL_EXPORTER_OTLP_ENDPOINT": "http://127.0.0.1:4318"
}'

# OpenCode: experimental.openTelemetry in its config, and the standard variables.
OPENCODE_ENV='{
  "OTEL_TRACES_EXPORTER": "otlp",
  "OTEL_LOGS_EXPORTER": "otlp",
  "OTEL_METRICS_EXPORTER": "otlp",
  "OTEL_EXPORTER_OTLP_PROTOCOL": "http/json",
  "OTEL_EXPORTER_OTLP_ENDPOINT": "http://127.0.0.1:4318"
}'

T3_WANT="$(node -e '
const [grok, opencode] = process.argv.slice(1).map((s) => JSON.parse(s));
console.log(JSON.stringify({
  observability: {
    otlpTracesUrl: "http://127.0.0.1:4318/v1/traces",
    otlpMetricsUrl: "http://127.0.0.1:4318/v1/metrics",
    otlpLogsUrl: "http://127.0.0.1:4318/v1/logs",
  },
  providers: {
    grok: { driver: "grok", env: grok },
    opencode: { driver: "opencode", env: opencode },
  },
}));' "$GROK_ENV" "$OPENCODE_ENV")"

CODEX_BLOCK='# >>> better-effect otel (tools/scripts/setup-otel.sh)
[otel]
environment = "better-effect"
log_user_prompt = true
exporter = { otlp-http = { endpoint = "http://127.0.0.1:4318/v1/logs", protocol = "binary" } }
# <<< better-effect otel'

# Print a TOML file without any [otel] or [otel.*] table and without our block.
codex_without_otel() {
  awk '
    /^# >>> better-effect otel/ { inblock = 1; next }
    /^# <<< better-effect otel/ { inblock = 0; next }
    inblock { next }
    /^[[:space:]]*\[/ {
      h = $0; sub(/^[[:space:]]*\[+[[:space:]]*/, "", h)
      skipping = (h ~ /^otel([[:space:]]*[].]|"?\.)/ || h ~ /^otel[[:space:]]*\]/)
    }
    skipping { next }
    { print }
  ' "$1"
}

# Print only the [otel] and [otel.*] tables of a TOML file that are not our block.
codex_otel_only() {
  awk '
    /^# >>> better-effect otel/ { inblock = 1; next }
    /^# <<< better-effect otel/ { inblock = 0; next }
    inblock { next }
    /^[[:space:]]*\[/ {
      h = $0; sub(/^[[:space:]]*\[+[[:space:]]*/, "", h)
      keeping = (h ~ /^otel([[:space:]]*[].]|"?\.)/ || h ~ /^otel[[:space:]]*\]/)
    }
    keeping { print }
  ' "$1"
}

opencode_config() {
  if [ -f "$OPENCODE_DIR/opencode.jsonc" ]; then echo "$OPENCODE_DIR/opencode.jsonc"
  elif [ -f "$OPENCODE_DIR/opencode.json" ]; then echo "$OPENCODE_DIR/opencode.json"
  else echo "$OPENCODE_DIR/opencode.jsonc"; fi
}

# ---------------------------------------------------------------- the collector
collector_config() {
  cat <<YAML
# Written by tools/scripts/setup-otel.sh. Loopback only. Nothing leaves this machine.
receivers:
  otlp:
    protocols:
      grpc:
        endpoint: $GRPC
      http:
        endpoint: $HTTP
processors:
  filter/short-spans:
    error_mode: ignore
    traces:
      span:
        - (end_time_unix_nano - start_time_unix_nano) < $MIN_SPAN_NANOS and status.code != STATUS_CODE_ERROR
exporters:
  file/logs:
    path: $BASE/logs.jsonl
    flush_interval: 1s
    rotation: { max_megabytes: 100, max_days: 7, max_backups: 20 }
  file/metrics:
    path: $BASE/metrics.jsonl
    flush_interval: 5s
    rotation: { max_megabytes: 100, max_days: 7, max_backups: 10 }
  # Traces are the largest signal: up to 20 GB, after the filter of the short spans.
  file/traces:
    path: $BASE/traces.jsonl
    flush_interval: 1s
    rotation: { max_megabytes: 100, max_days: 7, max_backups: 200 }
service:
  telemetry:
    metrics:
      level: none
  pipelines:
    logs: { receivers: [otlp], exporters: [file/logs] }
    metrics: { receivers: [otlp], exporters: [file/metrics] }
    traces: { receivers: [otlp], processors: [filter/short-spans], exporters: [file/traces] }
YAML
}

PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
UNIT="$HOME/.config/systemd/user/better-effect-otelcol.service"

service_file() {
  if [ "$OS_NAME" = "darwin" ]; then
    cat <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>$BIN</string><string>--config</string><string>$CONF</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$BASE/collector.log</string>
  <key>StandardErrorPath</key><string>$BASE/collector.log</string>
</dict>
</plist>
PLIST
  else
    cat <<UNIT
[Unit]
Description=better-effect local OpenTelemetry Collector (loopback only)
[Service]
ExecStart=$BIN --config $CONF
Restart=always
StandardOutput=append:$BASE/collector.log
StandardError=append:$BASE/collector.log
[Install]
WantedBy=default.target
UNIT
  fi
}

service_path() { if [ "$OS_NAME" = "darwin" ]; then echo "$PLIST"; else echo "$UNIT"; fi; }

service_restart() {
  if [ "$OS_NAME" = "darwin" ]; then
    local domain="gui/$(id -u)" i
    # bootout returns before launchd has unloaded the job; a bootstrap at once fails with error 5.
    if launchctl print "$domain/$LABEL" >/dev/null 2>&1; then
      launchctl bootout "$domain/$LABEL" 2>/dev/null || true
      for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
        launchctl print "$domain/$LABEL" >/dev/null 2>&1 || break
        sleep 0.5
      done
    fi
    for i in 1 2 3 4 5; do
      launchctl bootstrap "$domain" "$PLIST" 2>/dev/null && return 0
      sleep 1
    done
    launchctl bootstrap "$domain" "$PLIST"
  else
    systemctl --user daemon-reload
    systemctl --user enable --now better-effect-otelcol.service >/dev/null
    systemctl --user restart better-effect-otelcol.service
  fi
}

service_running() {
  if [ "$OS_NAME" = "darwin" ]; then
    launchctl print "gui/$(id -u)/$LABEL" 2>/dev/null | grep -q "state = running"
  else
    systemctl --user is-active --quiet better-effect-otelcol.service
  fi
}

service_remove() {
  if [ "$OS_NAME" = "darwin" ]; then
    launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
    [ -f "$PLIST" ] && rm -f "$PLIST" && changed "removed the service ($PLIST)"
  else
    systemctl --user disable --now better-effect-otelcol.service 2>/dev/null || true
    [ -f "$UNIT" ] && rm -f "$UNIT" && systemctl --user daemon-reload && changed "removed the service ($UNIT)"
  fi
  return 0
}

# Listening sockets on a port, as "address:port" lines.
listeners() {
  local port="$1"
  if command -v lsof >/dev/null; then
    lsof -nP -iTCP:"$port" -sTCP:LISTEN 2>/dev/null | awk 'NR>1 {print $9}' | sort -u
  else
    ss -Hltn "sport = :$port" 2>/dev/null | awk '{print $4}' | sort -u
  fi
}

sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1" | awk '{print $1}'; else shasum -a 256 "$1" | awk '{print $1}'; fi; }

install_binary() {
  if [ -x "$BIN" ] && "$BIN" --version 2>/dev/null | grep -q "$OTELCOL_VERSION"; then return 0; fi
  local tmp asset url want got
  tmp="$(mktemp -d -t setup-otel-dl.XXXXXX)"
  asset="otelcol-contrib_${OTELCOL_VERSION}_${OS_NAME}_${ARCH}.tar.gz"
  url="https://github.com/open-telemetry/opentelemetry-collector-releases/releases/download/v${OTELCOL_VERSION}"
  say "downloading $asset"
  curl -fsSL -o "$tmp/$asset" "$url/$asset"
  want="$(otelcol_sha256 "${OS_NAME}_${ARCH}")"
  got="$(sha256 "$tmp/$asset")"
  if [ -z "$want" ] || [ "$want" != "$got" ]; then
    rm -rf "$tmp"; echo "checksum mismatch for $asset (want ${want:-none}, got $got)" >&2; exit 1
  fi
  tar -xzf "$tmp/$asset" -C "$tmp" otelcol-contrib
  mkdir -p "$BIN_DIR"
  mv "$tmp/otelcol-contrib" "$BIN"
  chmod 755 "$BIN"
  [ "$OS_NAME" = "darwin" ] && xattr -d com.apple.quarantine "$BIN" 2>/dev/null || true
  rm -rf "$tmp"
  changed "installed otelcol-contrib $OTELCOL_VERSION ($BIN)"
}

# Send one OTLP log record over HTTP and find it in logs.jsonl.
self_test() {
  local id now body i
  id="setup-otel-selftest-$(date +%s)-$$"
  now="$(node -e 'console.log(String(BigInt(Date.now()) * 1000000n))')"
  body="{\"resourceLogs\":[{\"resource\":{\"attributes\":[{\"key\":\"service.name\",\"value\":{\"stringValue\":\"setup-otel\"}}]},\"scopeLogs\":[{\"logRecords\":[{\"timeUnixNano\":\"$now\",\"body\":{\"stringValue\":\"$id\"}}]}]}]}"
  if ! curl -fsS -o /dev/null -H 'Content-Type: application/json' --data "$body" "http://$HTTP/v1/logs"; then
    bad "self-test: the collector did not accept an OTLP log on $HTTP"; return
  fi
  for i in 1 2 3 4 5 6 7 8 9 10; do
    if grep -q "$id" "$BASE/logs.jsonl" 2>/dev/null; then ok "self-test: a log record went in on $HTTP and came out in $BASE/logs.jsonl"; return; fi
    sleep 1
  done
  bad "self-test: the record did not reach $BASE/logs.jsonl within 10 s (see $BASE/collector.log)"
}

# The collector checks a new config before the script installs it, so a bad config never stops the service.
validate_config() {
  local candidate
  candidate="$(mktemp -t setup-otel-config.XXXXXX)"
  collector_config >"$candidate"
  if ! "$BIN" validate --config "$candidate" >"$candidate.log" 2>&1; then
    echo "the collector refused the new config; the old config stays:" >&2
    tail -5 "$candidate.log" >&2
    rm -f "$candidate" "$candidate.log"
    exit 1
  fi
  rm -f "$candidate" "$candidate.log"
}

# ---------------------------------------------------------------- install
do_install() {
  mkdir -p "$BASE"
  chmod 700 "$BASE"
  install_binary
  local conf_changed=0 svc_changed=0
  if [ ! -f "$CONF" ] || [ "$(cat "$CONF")" != "$(collector_config)" ]; then conf_changed=1; fi
  if [ "$conf_changed" = 1 ]; then validate_config; fi
  write_if_changed "$CONF" "$(collector_config)" "collector config"
  local svc; svc="$(service_path)"
  if [ ! -f "$svc" ] || [ "$(cat "$svc")" != "$(service_file)" ]; then svc_changed=1; fi
  write_if_changed "$svc" "$(service_file)" "user service"
  if [ "$conf_changed" = 1 ] || [ "$svc_changed" = 1 ] || ! service_running; then
    service_restart
    changed "started the collector ($LABEL)"
    sleep 2
  fi

  # Claude Code (also the Claude slots of T3: they read ~/.claude/settings.json).
  if command -v claude >/dev/null || [ -d "$HOME/.claude" ]; then
    merge_json env-set "$CLAUDE_SETTINGS" "$CLAUDE_ENV" "Claude Code telemetry env"
  else skip "Claude Code is not installed"; fi

  # Codex: one [otel] table, replaced in place.
  if command -v codex >/dev/null || [ -d "$(dirname "$CODEX_CONFIG")" ]; then
    local next
    if [ -f "$CODEX_CONFIG" ] && [ ! -f "$PRIOR_CODEX" ] && ! grep -q '^# >>> better-effect otel' "$CODEX_CONFIG"; then
      codex_otel_only "$CODEX_CONFIG" >"$PRIOR_CODEX"
    fi
    if [ -f "$CODEX_CONFIG" ]; then
      next="$(codex_without_otel "$CODEX_CONFIG" | sed -e :a -e '/^\n*$/{$d;N;ba' -e '}')"
      next="$(printf '%s\n\n%s' "$next" "$CODEX_BLOCK")"
    else
      next="$CODEX_BLOCK"
    fi
    write_if_changed "$CODEX_CONFIG" "$next" "Codex [otel]"
  else skip "Codex is not installed"; fi

  # OpenCode: the switch in its config; the variables come from T3 below.
  if command -v opencode >/dev/null || [ -d "$OPENCODE_DIR" ]; then
    merge_json opencode-set "$(opencode_config)" "" "OpenCode experimental.openTelemetry"
  else skip "OpenCode is not installed"; fi

  # T3 Code: its own OTLP export, and the variables of the Grok and OpenCode providers.
  if [ -f "$T3_SETTINGS" ]; then
    merge_json t3-set "$T3_SETTINGS" "$T3_WANT" "T3 observability and provider environments"
  else skip "T3 Code settings not found ($T3_SETTINGS)"; fi

  if ! command -v grok >/dev/null; then skip "Grok is not installed (its variables are set in T3 anyway)"; fi

  do_check
  if [ "$CHANGED" = 1 ]; then
    say ""
    say "Next: restart T3 Code once, so its server and new provider sessions read the settings."
    say "Backups of each changed file: $BACKUPS"
  else
    say "Nothing changed."
  fi
}

# ---------------------------------------------------------------- check
do_check() {
  say "-- check"
  if [ -x "$BIN" ] && "$BIN" --version 2>/dev/null | grep -q "$OTELCOL_VERSION"; then ok "collector binary $OTELCOL_VERSION"; else bad "collector binary $OTELCOL_VERSION ($BIN)"; fi
  if [ -f "$CONF" ] && [ "$(cat "$CONF")" = "$(collector_config)" ]; then ok "collector config"; else bad "collector config ($CONF)"; fi
  if service_running; then ok "collector service is running"; else bad "collector service is not running (see $BASE/collector.log)"; fi
  local port l all
  for port in 4317 4318; do
    all="$(listeners "$port")"
    if [ -z "$all" ]; then bad "port $port: nothing listens"; continue; fi
    if printf '%s\n' "$all" | grep -v -q -E '^(127\.0\.0\.1|\[::1\]|::1):'; then bad "port $port listens beyond loopback: $(echo $all)"; else ok "port $port on loopback only"; fi
  done
  self_test
  if [ -f "$BASE/logs.jsonl" ]; then ok "file $BASE/logs.jsonl"; else bad "file $BASE/logs.jsonl is missing"; fi

  if command -v claude >/dev/null || [ -d "$HOME/.claude" ]; then
    [ "$(merge env-has "$CLAUDE_SETTINGS" "$CLAUDE_ENV")" = "ok" ] && ok "Claude Code ($CLAUDE_SETTINGS env)" || bad "Claude Code ($CLAUDE_SETTINGS env)"
  else skip "Claude Code is not installed"; fi
  if command -v codex >/dev/null || [ -d "$(dirname "$CODEX_CONFIG")" ]; then
    local n; n="$(grep -c -E '^[[:space:]]*\[otel[].]' "$CODEX_CONFIG" 2>/dev/null || true)"
    if grep -q '^# >>> better-effect otel' "$CODEX_CONFIG" 2>/dev/null && [ "${n:-0}" = "1" ]; then ok "Codex ($CODEX_CONFIG, one [otel] table)"; else bad "Codex ($CODEX_CONFIG: our block missing or ${n:-0} [otel] tables)"; fi
  else skip "Codex is not installed"; fi
  if command -v opencode >/dev/null || [ -d "$OPENCODE_DIR" ]; then
    [ "$(merge opencode-has "$(opencode_config)")" = "ok" ] && ok "OpenCode ($(opencode_config))" || bad "OpenCode ($(opencode_config))"
  else skip "OpenCode is not installed"; fi
  if [ -f "$T3_SETTINGS" ]; then
    local r; r="$(merge t3-has "$T3_SETTINGS" "$T3_WANT")"
    [ "$r" = "ok" ] && ok "T3 Code (observability, grok and opencode environments)" || bad "T3 Code: $r"
  else skip "T3 Code settings not found"; fi
  local recent
  recent="$(grep -h -o '"service.name","value":{"stringValue":"[^"]*"' "$BASE/logs.jsonl" 2>/dev/null | sed 's/.*"stringValue":"//; s/"$//' | sort | uniq -c | tr '\n' ';' || true)"
  say "services seen in logs.jsonl: ${recent:-none yet}"
}

# ---------------------------------------------------------------- uninstall
do_uninstall() {
  service_remove
  if [ -d "$BIN_DIR" ]; then rm -rf "$BIN_DIR"; changed "removed the binary ($BIN_DIR)"; fi
  [ -f "$CONF" ] && rm -f "$CONF" && changed "removed the collector config"
  [ -f "$CLAUDE_SETTINGS" ] && merge_json env-unset "$CLAUDE_SETTINGS" "$CLAUDE_ENV" "removed Claude Code telemetry env"
  if [ -f "$CODEX_CONFIG" ] && grep -q '^# >>> better-effect otel' "$CODEX_CONFIG"; then
    local rest
    rest="$(codex_without_otel "$CODEX_CONFIG" | sed -e :a -e '/^\n*$/{$d;N;ba' -e '}')"
    if [ -s "$PRIOR_CODEX" ]; then rest="$(printf '%s\n\n%s' "$rest" "$(cat "$PRIOR_CODEX")")"; fi
    write_if_changed "$CODEX_CONFIG" "$rest" "removed Codex [otel]"
  fi
  local oc; oc="$(opencode_config)"
  [ -f "$oc" ] && merge_json opencode-unset "$oc" "" "removed OpenCode experimental.openTelemetry"
  [ -f "$T3_SETTINGS" ] && merge_json t3-unset "$T3_SETTINGS" "$T3_WANT" "removed T3 observability and provider environments"
  rm -f "$PRIOR" "$PRIOR_CODEX"
  say ""
  say "The settings were removed key by key, and each value from before the install came back."
  say "A value that a person changed after the install stays."
  say "The files as they were before the first install: $BACKUPS/*.orig"
  say "The event files stay in $BASE. Delete that folder to remove them."
  [ "$CHANGED" = 1 ] || say "Nothing changed."
}

case "$MODE" in
  install) do_install ;;
  check) do_check ;;
  uninstall) do_uninstall ;;
esac
exit "$FAILED"
