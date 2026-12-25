import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { env } from 'node:process';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { ENTRY } from './support/setup-fixture.ts';

const TIMEOUT = 60_000;

const CLAUDE = {
  theme: 'dark',
  env: { OTEL_EXPORTER_OTLP_ENDPOINT: 'http://mine:4317', KEEP: '1' },
};
const OPENCODE = { model: 'x', experimental: { foo: 1 } };
const T3 = { other: true, providerInstances: { codex: { driver: 'codex' } } };
const CODEX = 'model = "a"\n\n[otel]\ntrace_exporter = "x"\n';
const CODEX_PLAIN = 'model = "a"\n';
const OLD_CODEX_BLOCK = [
  '# >>> better-effect otel (tools/scripts/setup-otel.sh)',
  '[otel]',
  'environment = "better-effect"',
  'log_user_prompt = true',
  'exporter = { otlp-http = { endpoint = "http://127.0.0.1:4318/v1/logs", protocol = "binary" } }',
  '# <<< better-effect otel',
].join('\n');
const GROK_PLAIN = 'model = "grok-x"\n\n[ui]\ntheme = "dark"\n';
const OLD_GROK_BLOCK = [
  '# >>> better-effect otel grok (tools/scripts/setup-otel.sh)',
  'telemetry.otel_enabled = true',
  'telemetry.otel_metrics_exporter = "otlp"',
  'telemetry.otel_logs_exporter = "otlp"',
  'telemetry.otel_endpoint = "http://127.0.0.1:4318"',
  'telemetry.otel_protocol = "http/protobuf"',
  '# <<< better-effect otel grok',
].join('\n');

function markerLines(file: string): readonly string[] {
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.includes('better-effect otel'));
}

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
    const result = spawnSync(
      process.execPath,
      ['--conditions=@better-effect/source', ENTRY, ...mode],
      {
        encoding: 'utf8',
        env: {
          PATH: `${bin}:${env['PATH'] ?? ''}`,
          HOME: home,
          BE_OTEL_HOME: base,
        },
      },
    );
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

  it(
    '[SOU-04] a Codex and a Grok config with the block of the old shell script get one new block, keep it on a second install and lose every marker line on uninstall',
    () => {
      const codex = files().codex;
      const grok = path.join(home, '.grok/config.toml');
      write(codex, `${CODEX_PLAIN}\n${OLD_CODEX_BLOCK}\n`);
      write(grok, `${OLD_GROK_BLOCK}\n\n${GROK_PLAIN}`);
      setup([]);
      expect(markerLines(codex)).toStrictEqual([
        '# >>> better-effect otel (pnpm setup-otel)',
        '# <<< better-effect otel',
      ]);
      expect(markerLines(grok)).toStrictEqual([
        '# >>> better-effect otel grok (pnpm setup-otel)',
        '# <<< better-effect otel grok',
      ]);
      const installed = [readFileSync(codex, 'utf8'), readFileSync(grok, 'utf8')];
      setup([]);
      expect([readFileSync(codex, 'utf8'), readFileSync(grok, 'utf8')]).toStrictEqual(installed);
      setup(['--uninstall']);
      expect(markerLines(codex)).toStrictEqual([]);
      expect(markerLines(grok)).toStrictEqual([]);
      expect(readFileSync(codex, 'utf8').trim()).toBe(CODEX_PLAIN.trim());
      expect(readFileSync(grok, 'utf8').trim()).toBe(GROK_PLAIN.trim());
    },
    TIMEOUT,
  );

  it(
    '[SOU-05] a Codex config that is no valid TOML stays as it is, the uninstall says so and keeps the record, and the next one after the correction ends it',
    () => {
      setup([]);
      const { codex } = files();
      const good = readFileSync(codex, 'utf8');
      const broken = good.replace('model = "a"', 'model = "a');
      write(codex, broken);
      const refused = setup(['--uninstall']);
      expect(refused).toContain('is left as it is: it is no valid TOML (line 1)');
      expect(refused).toContain('Not each setting was removed');
      expect(readFileSync(codex, 'utf8')).toBe(broken);
      expect(readFileSync(path.join(base, 'prior.json'), 'utf8')).toContain('[otel]');
      write(codex, good);
      expect(setup(['--uninstall'])).toContain('The settings were removed key by key');
      expect(readFileSync(codex, 'utf8').trim()).toBe(CODEX.trim());
    },
    TIMEOUT,
  );

  it(
    '[SOU-06] a record of the saved values that does not parse stops the install and the uninstall before the collector or a config changes, and the check says that a Codex block with no closing marker is damaged',
    () => {
      setup([]);
      const { codex } = files();
      const record = path.join(base, 'prior.json');
      const installed = readFileSync(codex, 'utf8');
      const collector = path.join(base, 'bin/otelcol-contrib');
      write(record, '{');
      for (const mode of [['--uninstall'], []]) {
        setup(mode);
        expect(readFileSync(codex, 'utf8')).toBe(installed);
        expect(readFileSync(record, 'utf8')).toBe('{');
        expect(existsSync(collector)).toBe(true);
      }
      const closing = markerLines(codex).at(-1) ?? '';
      write(codex, installed.replace(`${closing}\n`, ''));
      expect(setup(['--check'])).toContain('our block is missing or damaged');
    },
    TIMEOUT,
  );
});
