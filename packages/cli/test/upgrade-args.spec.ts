import { panic } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import type { ExitCode } from '../src/exit-codes.ts';
import { parseUpgradeArgs } from '../src/upgrade/args.ts';
import { exitCodeOf } from '../src/upgrade/run.ts';

describe('[upgrade args]', () => {
  it('[upgrade args] no flags give the defaults', () => {
    expect(parseUpgradeArgs([])).toStrictEqual({
      kind: 'ok',
      options: {
        install: true,
        bench: true,
        reportDir: 'be-migration',
        timeout: 'wait-for-cleanup',
        airlockTransient: 'preserve',
        importStyle: 'packages',
        allowNodeMismatch: false,
      },
    });
  });

  it('[upgrade args] only the public flags are read', () => {
    const parsed = parseUpgradeArgs(['--only', 'src/**', '--no-bench', '--report-dir', 'out']);
    expect(parseUpgradeArgs(['--plan', '--json'])).toStrictEqual({
      kind: 'ok',
      options: {
        plan: 'json',
        install: true,
        bench: true,
        reportDir: 'be-migration',
        timeout: 'wait-for-cleanup',
        airlockTransient: 'preserve',
        importStyle: 'packages',
        allowNodeMismatch: false,
      },
    });
    expect(parsed).toStrictEqual({
      kind: 'ok',
      options: {
        only: 'src/**',
        install: true,
        bench: false,
        reportDir: 'out',
        timeout: 'wait-for-cleanup',
        airlockTransient: 'preserve',
        importStyle: 'packages',
        allowNodeMismatch: false,
      },
    });
  });

  const REMOVED_FLAGS: readonly (readonly [readonly string[], string])[] = [
    [['--deps-from', '/tarballs'], '--deps-from'],
    [['--import-style', 'kit'], '--import-style'],
    [['--semantics', 'timeout=deadline'], '--semantics'],
    [['--no-install'], '--no-install'],
    [['--gate'], '--gate'],
    [['--allow-node-mismatch'], '--allow-node-mismatch'],
    [['--explain'], '--explain'],
    [['--write-config'], '--write-config'],
  ];

  for (const [args, flag] of REMOVED_FLAGS) {
    it(`[AC3] the removed flags ${JSON.stringify(args)} are an unknown option that lists the valid ones`, () => {
      expect(parseUpgradeArgs(args)).toStrictEqual({
        kind: 'invalid',
        message: `Unknown option: ${flag}. Usage: better-effect upgrade [--only <glob>] [--no-bench] [--report-dir <dir>] [--plan [--json]]`,
      });
    });
  }

  it('[upgrade args] an unknown flag is a usage error naming it', () => {
    expect(parseUpgradeArgs(['--frobnicate'])).toStrictEqual({
      kind: 'invalid',
      message:
        'Unknown option: --frobnicate. Usage: better-effect upgrade [--only <glob>] [--no-bench] [--report-dir <dir>] [--plan [--json]]',
    });
  });

  it('[upgrade args] a missing value is a usage error', () => {
    expect(parseUpgradeArgs(['--only'])).toStrictEqual({
      kind: 'invalid',
      message: 'Option --only needs a value.',
    });
  });

  it('[upgrade args] each argument is read once by its index, and none after the first error', () => {
    const reads: string[] = [];
    const args = new Proxy(['--no-bench', '--only', 'src/**'], {
      get: (target, key, receiver): unknown => {
        reads.push(String(key));
        return Reflect.get(target, key, receiver);
      },
    });
    expect(parseUpgradeArgs(args)).toMatchObject({ options: { bench: false, only: 'src/**' } });
    expect(reads).toStrictEqual(['length', '0', '1', '2']);
    const unread = ['--unknown', 'ignored', 'unread'];
    Object.defineProperty(unread, 2, { get: () => panic(new RangeError('read')) });
    expect(parseUpgradeArgs(unread)).toMatchObject({ kind: 'invalid' });
    const iterated = Object.assign(['--unknown'], {
      [Symbol.iterator]: () => ['--no-bench'].values(),
    });
    expect(parseUpgradeArgs(iterated)).toMatchObject({ kind: 'invalid' });
    Object.defineProperty(unread, 0, { get: () => panic(new RangeError('unreadable')) });
    expect(() => parseUpgradeArgs(unread)).toThrow('unreadable');
  });
});

describe('[upgrade exit codes]', () => {
  it('[exitCodeOf] an empty list is 0', () => {
    expect(exitCodeOf([])).toBe(0);
  });

  it('[exitCodeOf][regression] the first of 7, 2, 6, 3, 1, 4, 0 present wins', () => {
    const cases: readonly [readonly ExitCode[], ExitCode][] = [
      [[4, 1, 3, 6, 2, 7], 7],
      [[4, 1, 3, 6, 2], 2],
      [[4, 1, 3, 6], 6],
      [[4, 1, 3], 3],
      [[4, 1], 1],
      [[4, 0], 4],
      [[0, 0], 0],
    ];
    for (const [input, expected] of cases) expect(exitCodeOf(input)).toBe(expected);
  });
});
