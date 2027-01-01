import { describe, expect, it } from '@rstest/core';
import { HARNESS_ORDER } from '../src/polish/launchers.ts';
import { parseUpgradeArgs } from '../src/upgrade/args.ts';

const DEFAULTS = {
  install: true,
  bench: true,
  reportDir: 'be-migration',
  timeout: 'wait-for-cleanup',
  airlockTransient: 'preserve',
  importStyle: 'packages',
  allowNodeMismatch: false,
} as const;

const UNKNOWN = (flag: string): string =>
  `Unknown option: ${flag}. Usage: better-effect upgrade [--only <glob>] [--no-bench] [--report-dir <dir>] [--plan [--json]]`;

describe('upgrade --polish parsing', () => {
  it('[PO-01] --polish in every form is an unknown option of upgrade', () => {
    const forms = [
      '--polish',
      '--polish=auto',
      ...HARNESS_ORDER.map((name) => `--polish=${name}`),
      '--polish=claude',
      '--polish=',
    ];
    for (const form of forms) {
      expect(parseUpgradeArgs([form]), form).toStrictEqual({
        kind: 'invalid',
        message: UNKNOWN(form),
      });
    }
  });

  it('[PO-01][regression] without a polish flag the options hold no polishHarness key', () => {
    const parsed = parseUpgradeArgs([]);
    expect(parsed).toStrictEqual({ kind: 'ok', options: DEFAULTS });
    expect(parsed.kind === 'ok' && 'polishHarness' in parsed.options).toBe(false);
  });

  it('[PO-02] --polish-rounds and --max-rounds stay unknown options', () => {
    for (const flag of ['--polish-rounds', '--max-rounds']) {
      expect(parseUpgradeArgs([flag, '3']), flag).toStrictEqual({
        kind: 'invalid',
        message: UNKNOWN(flag),
      });
    }
  });
});
