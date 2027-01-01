import { describe, expect, it } from '@rstest/core';
import { ExitCode } from '../src/exit-codes.ts';
import { main } from '../src/main.ts';
import type { Fs, Io } from '../src/ports.ts';
import type { ParsedUpgradeArgs } from '../src/upgrade.ts';
import { parseUpgradeArgs } from '../src/upgrade/args.ts';
import { valueOfOp } from './support/op-value.ts';

const DEFAULTS = {
  install: true,
  bench: true,
  reportDir: 'be-migration',
  timeout: 'wait-for-cleanup',
  airlockTransient: 'preserve',
  importStyle: 'packages',
  allowNodeMismatch: false,
} as const;

const unknownOption = (flag: string): string =>
  `Unknown option: ${flag}. Usage: better-effect upgrade [--only <glob>] [--no-bench] [--report-dir <dir>] [--plan [--json]]`;

const planOf = (parsed: ParsedUpgradeArgs): string | undefined =>
  parsed.kind === 'ok' ? parsed.options.plan : parsed.message;

const CONFLICTS: readonly (readonly [args: readonly string[], message: string])[] = [
  [['--json'], '--json requires --plan.'],
  [['--plan', '--report-dir', 'be-migration'], '--plan cannot be used with --report-dir.'],
  [['--report-dir', 'out', '--plan'], '--plan cannot be used with --report-dir.'],
];

interface CommandRun {
  readonly io: Io;
  readonly err: string[];
  readonly attempts: string[];
}

function commandRun(): CommandRun {
  const err: string[] = [];
  const attempts: string[] = [];
  const note =
    (label: string) =>
    async (path: string): Promise<void> => {
      attempts.push(`${label} ${path}`);
      return Promise.resolve();
    };
  const fs: Fs = {
    readText: async () => Promise.resolve(''),
    writeText: async (path) => note('write')(path),
    exists: async () => Promise.resolve(false),
    list: async () => Promise.resolve([]),
    rename: async (path) => note('rename')(path),
    remove: async (path) => note('remove')(path),
    createText: async (path) => note('create')(path),
    createDir: async (path) => {
      attempts.push(`createDir ${path}`);
      return Promise.resolve(true);
    },
    link: async (target, path) => {
      attempts.push(`link ${target} ${path}`);
      return Promise.resolve();
    },
  };
  const io: Io = {
    cwd: '/proj',
    out: () => undefined,
    err: (text) => {
      err.push(text);
    },
    exec: { run: async () => Promise.resolve({ code: 0, stdout: '', stderr: '' }) },
    git: {
      isClean: async () => Promise.resolve(true),
      headSha: async () => Promise.resolve('abc'),
    },
    fs,
  };
  return { io, err, attempts };
}

const ACCEPTED = ['--only', 'src/**', '--no-bench'];

describe('upgrade --plan arguments', () => {
  it('[UPA-01] UP-06 --plan asks for the text plan and --json for the JSON plan, in either order', () => {
    expect(planOf(parseUpgradeArgs(['--plan']))).toBe('text');
    expect(planOf(parseUpgradeArgs(['--plan', '--json']))).toBe('json');
    expect(planOf(parseUpgradeArgs(['--json', '--plan']))).toBe('json');
  });

  it('[UPA-02] UP-06 a conflict names both flags, exits 2 and writes nothing', async () => {
    for (const [args, message] of CONFLICTS) {
      expect(parseUpgradeArgs(args)).toStrictEqual({ kind: 'invalid', message });

      const command = commandRun();
      const code = await valueOfOp(main(['upgrade', ...args], command.io));

      expect(code).toBe(ExitCode.USAGE);
      expect(command.err).toStrictEqual([`${message}\n`]);
      expect(command.attempts).toStrictEqual([]);
    }
  });

  it('[UPA-03] UP-06 the other upgrade options are accepted beside --plan', () => {
    expect(parseUpgradeArgs(['--plan', ...ACCEPTED])).toStrictEqual({
      kind: 'ok',
      options: { ...DEFAULTS, plan: 'text', only: 'src/**', bench: false },
    });
    expect(parseUpgradeArgs(['--plan', '--json', '--only', 'src/**', '--no-bench'])).toStrictEqual({
      kind: 'ok',
      options: { ...DEFAULTS, plan: 'json', only: 'src/**', bench: false },
    });
  });

  it('[UPA-04][regression] UP-13 without --plan the options hold no plan member', () => {
    expect(parseUpgradeArgs(ACCEPTED)).toStrictEqual({
      kind: 'ok',
      options: { ...DEFAULTS, only: 'src/**', bench: false },
    });
  });

  it('[UPA-05] UP-15 the unknown-option message names --plan and --json', () => {
    expect(parseUpgradeArgs(['--nope'])).toStrictEqual({
      kind: 'invalid',
      message: unknownOption('--nope'),
    });
  });

  it('[UPA-06] UP-06 repeated switches stay switches and the glob is kept as supplied', () => {
    for (const only of ['', 'src/a b/**', 'x\r\n']) {
      expect(
        parseUpgradeArgs(['--json', '--plan', '--plan', '--json', '--only', only]),
      ).toStrictEqual({ kind: 'ok', options: { ...DEFAULTS, only, plan: 'json' } });
    }
    for (const flag of ['--plan=x', '--jsonx', '--plan\r\n']) {
      expect(parseUpgradeArgs([flag])).toStrictEqual({
        kind: 'invalid',
        message: unknownOption(flag),
      });
    }
    expect(parseUpgradeArgs(['--only', '--plan'])).toStrictEqual({
      kind: 'invalid',
      message: 'Option --only needs a value.',
    });
  });
});
