import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { env } from 'node:process';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';

const SCRIPT = path.resolve(import.meta.dirname, '../../../../tools/scripts/setup-otel.sh');
const TIMEOUT = 60_000;

const CLAUDE = {
  theme: 'dark',
  env: { OTEL_EXPORTER_OTLP_ENDPOINT: 'http://mine:4317', KEEP: '1' },
};
const OPENCODE = { model: 'x', experimental: { foo: 1 } };
const T3 = { other: true, providerInstances: { codex: { driver: 'codex' } } };
const CODEX = 'model = "a"\n\n[otel]\ntrace_exporter = "x"\n';

function withKey(value: unknown, key: string, next: (inner: unknown) => unknown): unknown {
  return isRecord(value) ? { ...value, [key]: next(value[key]) } : value;
}

function stubsOf(): Readonly<Record<string, string>> {
  return {
    systemctl: '#!/bin/sh\nexit 0\n',
    launchctl: '#!/bin/sh\n[ "$1" = print ] && echo "state = running"\nexit 0\n',
    lsof: '#!/bin/sh\nport=$(echo "$2" | sed "s/.*://")\nprintf "COMMAND PID USER FD TYPE DEVICE SIZE NODE NAME\\nx 1 u 3u IPv4 0 0t0 TCP 127.0.0.1:%s (LISTEN)\\n" "$port"\n',
    curl: '#!/bin/sh\nwhile [ $# -gt 0 ]; do\n  if [ "$1" = "--data" ]; then printf "%s\\n" "$2" >> "$BE_OTEL_HOME/logs.jsonl"; fi\n  shift\ndone\nexit 0\n',
  };
}

describe('[setup-otel-uninstall] uninstall removes key by key and gives back the prior values', () => {
  let root = '';
  let home = '';
  let base = '';
  let bin = '';

  function write(file: string, content: string, mode?: number): void {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
    if (mode !== undefined) chmodSync(file, mode);
  }

  function json(file: string): unknown {
    const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
    return value;
  }

  function files(): Readonly<Record<'claude' | 'opencode' | 't3' | 'codex', string>> {
    return {
      claude: path.join(home, '.claude/settings.json'),
      opencode: path.join(home, '.config/opencode/opencode.json'),
      t3: path.join(home, '.t3/userdata/settings.json'),
      codex: path.join(home, '.codex/config.toml'),
    };
  }

  function setup(mode: readonly string[]): string {
    const result = spawnSync('bash', [SCRIPT, ...mode], {
      encoding: 'utf8',
      env: {
        PATH: `${bin}:${env['PATH'] ?? ''}`,
        HOME: home,
        BE_OTEL_HOME: base,
      },
    });
    return `${result.stdout}${result.stderr}`;
  }

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'setup-otel-uninstall-'));
    home = path.join(root, 'home');
    base = path.join(root, 'otel');
    bin = path.join(root, 'bin');
    for (const [name, content] of Object.entries(stubsOf()))
      write(path.join(bin, name), content, 0o755);
    write(
      path.join(base, 'bin/otelcol-contrib'),
      '#!/bin/sh\n[ "$1" = "--version" ] && echo "otelcol-contrib version 0.167.0"\nexit 0\n',
      0o755,
    );
    const paths = files();
    write(paths.claude, `${JSON.stringify(CLAUDE, undefined, 2)}\n`);
    write(paths.opencode, `${JSON.stringify(OPENCODE, undefined, 2)}\n`);
    write(paths.t3, `${JSON.stringify(T3, undefined, 2)}\n`);
    write(paths.codex, CODEX);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    '[SOU-01] install then uninstall gives back each config as it was before the install',
    () => {
      setup([]);
      const paths = files();
      expect(json(paths.claude)).toMatchObject({
        env: { OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:4317' },
      });
      expect(readFileSync(paths.codex, 'utf8')).toContain('# >>> better-effect otel');
      setup(['--uninstall']);
      expect(json(paths.claude)).toStrictEqual(CLAUDE);
      expect(json(paths.opencode)).toStrictEqual(OPENCODE);
      expect(json(paths.t3)).toStrictEqual(T3);
      expect(readFileSync(paths.codex, 'utf8').trim()).toBe(CODEX.trim());
    },
    TIMEOUT,
  );

  it(
    '[SOU-02] a value that a person changed after the install stays, and the rest goes',
    () => {
      setup([]);
      const paths = files();
      const claude = withKey(json(paths.claude), 'env', (values) =>
        withKey(values, 'OTEL_EXPORTER_OTLP_ENDPOINT', () => 'http://later:4317'),
      );
      write(paths.claude, `${JSON.stringify(claude, undefined, 2)}\n`);
      const t3 = withKey(json(paths.t3), 'providerInstances', (instances) =>
        withKey(instances, 'grok', (grok) =>
          withKey(grok, 'environment', (list) =>
            isArray(list) ? [...list, { name: 'MINE', value: '1' }] : list,
          ),
        ),
      );
      write(paths.t3, `${JSON.stringify(t3, undefined, 2)}\n`);
      setup(['--uninstall']);
      expect(json(paths.claude)).toStrictEqual({
        theme: 'dark',
        env: { OTEL_EXPORTER_OTLP_ENDPOINT: 'http://later:4317', KEEP: '1' },
      });
      expect(json(paths.t3)).toStrictEqual({
        ...T3,
        providerInstances: {
          ...T3.providerInstances,
          grok: { driver: 'grok', environment: [{ name: 'MINE', value: '1' }] },
        },
      });
    },
    TIMEOUT,
  );

  it(
    '[SOU-03] a second install keeps the record of the first, so the uninstall still gives back the first values',
    () => {
      setup([]);
      setup([]);
      setup(['--uninstall']);
      const paths = files();
      expect(json(paths.claude)).toStrictEqual(CLAUDE);
      expect(json(paths.t3)).toStrictEqual(T3);
      expect(readFileSync(paths.codex, 'utf8').trim()).toBe(CODEX.trim());
    },
    TIMEOUT,
  );
});
