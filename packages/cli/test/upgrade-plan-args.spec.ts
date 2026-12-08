import { describe, expect, it } from '@rstest/core';
import { ExitCode } from '../src/exit-codes.ts';
import { main } from '../src/main.ts';
import type { Fs, Io } from '../src/ports.ts';
import { parseUpgradeArgs } from '../src/upgrade.ts';
import type { ParsedUpgradeArgs } from '../src/upgrade.ts';

const messageOf = (parsed: ParsedUpgradeArgs): string => (parsed.ok ? '' : parsed.message);
const planOf = (parsed: ParsedUpgradeArgs): string | undefined =>
  parsed.ok ? parsed.options.plan : messageOf(parsed);

const CONFLICTS: readonly (readonly [args: readonly string[], names: readonly string[]])[] = [
  [['--json'], ['--json', '--plan']],
  [
    ['--plan', '--gate'],
    ['--plan', '--gate'],
  ],
  [
    ['--plan', '--deps-from', 'tarballs'],
    ['--plan', '--deps-from'],
  ],
  [
    ['--report-dir', 'out', '--plan'],
    ['--plan', '--report-dir'],
  ],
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
    clock: { nowMs: () => 0 },
    fs,
  };
  return { io, err, attempts };
}

const ACCEPTED = [
  '--only',
  'src/**',
  '--semantics',
  'timeout=deadline',
  '--import-style',
  'kit',
  '--allow-node-mismatch',
  '--no-install',
  '--no-bench',
];

describe('upgrade --plan arguments', () => {
  it('[UP-06] --plan asks for the text plan and --json for the JSON plan, in either order', () => {
    expect(planOf(parseUpgradeArgs(['--plan']))).toBe('text');
    expect(planOf(parseUpgradeArgs(['--plan', '--json']))).toBe('json');
    expect(planOf(parseUpgradeArgs(['--json', '--plan']))).toBe('json');
  });

  for (const [args, names] of CONFLICTS) {
    it(`[UP-06] ${args.join(' ')} is a usage error that names the pair`, async () => {
      const parsed = parseUpgradeArgs(args);

      expect(parsed.ok).toBe(false);
      for (const name of names) expect(messageOf(parsed)).toContain(name);
      expect(messageOf(parsed)).not.toContain('Unknown option');

      const command = commandRun();
      const code = await main(['upgrade', ...args], command.io);

      expect(code).toBe(ExitCode.USAGE);
      for (const name of names) expect(command.err.join('')).toContain(name);
      expect(command.attempts).toEqual([]);
    });
  }

  it('[UP-06] the other upgrade options are accepted beside --plan', () => {
    const parsed = parseUpgradeArgs(['--plan', ...ACCEPTED]);

    expect(parsed).toMatchObject({
      ok: true,
      options: {
        plan: 'text',
        only: 'src/**',
        timeout: 'deadline',
        importStyle: 'kit',
        allowNodeMismatch: true,
        install: false,
        bench: false,
      },
    });
  });

  it('[UP-13] [regression] without --plan the options hold no plan member', () => {
    const parsed = parseUpgradeArgs(ACCEPTED);

    expect(parsed.ok).toBe(true);
    expect(parsed.ok && 'plan' in parsed.options).toBe(false);
  });

  it('[UP-15] the unknown-option message keeps its words and names --plan and --json', () => {
    const message = messageOf(parseUpgradeArgs(['--nope']));

    expect(message).toContain('Unknown option: --nope.');
    expect(message).toContain('for the options of upgrade');
    expect(message).toContain('--plan');
    expect(message).toContain('--json');
  });
});
