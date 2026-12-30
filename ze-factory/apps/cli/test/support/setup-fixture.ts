import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { env } from 'node:process';

export const ENTRY = path.resolve(import.meta.dirname, '../../src/setup-otel-main.ts');
export const TIMEOUT = 60_000;

export interface Bed {
  readonly home: string;
  readonly base: string;
  readonly bin: string;
}

const STUBS: Readonly<Record<string, string>> = Object.freeze({
  systemctl: '#!/bin/sh\nexit 0\n',
  launchctl: '#!/bin/sh\n[ "$1" = print ] && echo "state = running"\nexit 0\n',
  lsof: '#!/bin/sh\nport=$(echo "$2" | sed "s/.*://")\nprintf "COMMAND PID USER FD TYPE DEVICE SIZE NODE NAME\\nx 1 u 3u IPv4 0 0t0 TCP 127.0.0.1:%s (LISTEN)\\n" "$port"\n',
  curl: '#!/bin/sh\nwhile [ $# -gt 0 ]; do\n  if [ "$1" = "--data" ]; then printf "%s\\n" "$2" >> "$BE_OTEL_HOME/logs.jsonl"; fi\n  shift\ndone\nexit 0\n',
});

export function writeFile(file: string, content: string, mode?: number): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
  if (mode !== undefined) chmodSync(file, mode);
}

export function bedAt(root: string): Bed {
  const bed: Bed = {
    home: path.join(root, 'home'),
    base: path.join(root, 'otel'),
    bin: path.join(root, 'bin'),
  };
  for (const [name, content] of Object.entries(STUBS))
    writeFile(path.join(bed.bin, name), content, 0o755);
  writeFile(
    path.join(bed.base, 'bin/otelcol-contrib'),
    '#!/bin/sh\n[ "$1" = "--version" ] && echo "otelcol-contrib version 0.167.0"\nexit 0\n',
    0o755,
  );
  return bed;
}

export function runSetup(bed: Bed, mode: readonly string[]): string {
  const result = spawnSync(
    process.execPath,
    ['--conditions=@better-effect/source', ENTRY, ...mode],
    {
      encoding: 'utf8',
      env: {
        PATH: `${bed.bin}:${env['PATH'] ?? ''}`,
        HOME: bed.home,
        BE_OTEL_HOME: bed.base,
      },
    },
  );
  return `${result.stdout}${result.stderr}`;
}
