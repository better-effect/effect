import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';

const ENTRY = path.resolve(import.meta.dirname, '../src/setup-otel-main.ts');
const TIMEOUT = 60_000;
const EXIT_FAILED = 1;
const EXIT_USAGE = 2;

interface Ran {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function setupIn(root: string, args: readonly string[]): Ran {
  const result = spawnSync(
    process.execPath,
    ['--conditions=@better-effect/source', ENTRY, ...args],
    {
      encoding: 'utf8',
      env: {
        PATH: path.join(root, 'bin'),
        HOME: path.join(root, 'home'),
        BE_OTEL_HOME: path.join(root, 'otel'),
      },
    },
  );
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

function linesOf(ran: Ran, home: string): readonly string[] {
  return ran.stdout.split('\n').map((line) => line.replaceAll(home, '<home>'));
}

describe('otel entries: unit tests generated from this BDD description: Given the setup-otel entry of the CLI and a temp home with an empty PATH, When it runs with --check, an unknown flag or --help, Then the harness lines are the ones that setup-otel printed before the registry, an unknown flag exits 2 with the old message and no output, and a missing collector binary gives the FAIL line and exit 1 and no throw (ZFC-01, ZFC-02, ZFC-03)', () => {
  let root = '';

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'otel-entries-'));
    mkdirSync(path.join(root, 'bin'), { recursive: true });
    mkdirSync(path.join(root, 'home'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    '[ZFC-01] --check names the five harnesses in the old order with the old words, for a home with none and for a home with a Claude settings file (valid)',
    () => {
      const blank = linesOf(setupIn(root, ['--check']), root);
      expect(blank.filter((line) => /Claude|Codex|Grok|OpenCode|T3/u.test(line))).toStrictEqual([
        'SKIP Claude Code is not installed',
        'SKIP Codex is not installed',
        'SKIP Grok is not installed',
        'SKIP OpenCode is not installed',
        'SKIP T3 Code settings not found',
      ]);
      const settings = path.join(root, 'home', '.claude', 'settings.json');
      mkdirSync(path.dirname(settings), { recursive: true });
      writeFileSync(settings, '{}\n');
      const seeded = setupIn(root, ['--check']);
      expect(linesOf(seeded, root).filter((line) => line.includes('Claude'))).toStrictEqual([
        `FAIL Claude Code (${settings.replaceAll(root, '<home>')} env)`,
      ]);
      expect(seeded.code).toBe(EXIT_FAILED);
    },
    TIMEOUT,
  );

  it(
    '[ZFC-02] an unknown flag exits 2 with the old message on stderr and no output, and --help prints the usage and exits 0 (invalid)',
    () => {
      const unknown = setupIn(root, ['--bogus']);
      expect(unknown.code).toBe(EXIT_USAGE);
      expect(unknown.stdout).toBe('');
      expect(unknown.stderr).toBe('unknown argument: --bogus\n');
      const help = setupIn(root, ['--help']);
      expect(help.code).toBe(0);
      expect(help.stdout.startsWith('setup-otel: one local OpenTelemetry Collector')).toBe(true);
    },
    TIMEOUT,
  );

  it(
    '[ZFC-03] a missing collector binary gives the FAIL line, exit 1, and no throw on stderr (exceptional)',
    () => {
      const ran = setupIn(root, ['--check']);
      const lines = linesOf(ran, root);
      expect(lines[0]).toBe('-- check');
      expect(lines[1]).toBe('FAIL collector binary 0.167.0 (<home>/otel/bin/otelcol-contrib)');
      expect(lines[2]).toBe('FAIL collector config (<home>/otel/config.yaml)');
      expect(ran.code).toBe(EXIT_FAILED);
      expect(ran.stderr).toBe('');
    },
    TIMEOUT,
  );
});
