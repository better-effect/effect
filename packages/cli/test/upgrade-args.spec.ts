import { describe, expect, it } from '@rstest/core';
import type { ExitCode } from '../src/exit-codes.ts';
import { exitCodeOf, parseUpgradeArgs } from '../src/upgrade.ts';

describe('[upgrade args]', () => {
  it('[upgrade args] no flags give the defaults', () => {
    expect(parseUpgradeArgs([])).toStrictEqual({
      ok: true,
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

  it('[upgrade args] only the three public flags are read', () => {
    const parsed = parseUpgradeArgs(['--only', 'src/**', '--no-bench', '--report-dir', 'out']);
    expect(parsed).toStrictEqual({
      ok: true,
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
        ok: false,
        message: `Unknown option: ${flag}. Usage: better-effect upgrade [--only <glob>] [--no-bench] [--report-dir <dir>]`,
      });
    });
  }

  it('[upgrade args] an unknown flag is a usage error naming it', () => {
    const parsed = parseUpgradeArgs(['--frobnicate']);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.message).toBe(
        'Unknown option: --frobnicate. Usage: better-effect upgrade [--only <glob>] [--no-bench] [--report-dir <dir>]',
      );
    }
  });

  it('[upgrade args] a missing value is a usage error', () => {
    const parsed = parseUpgradeArgs(['--only']);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.message).toBe('Option --only needs a value.');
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
