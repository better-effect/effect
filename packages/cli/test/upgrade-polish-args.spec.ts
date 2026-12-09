import { describe, expect, it } from '@rstest/core';
import { HARNESS_ORDER } from '../src/polish/launchers.ts';
import { parseUpgradeArgs } from '../src/upgrade.ts';

const HINT = 'Use claude-code, codex, cursor or gemini, or --polish alone to detect one.';
const DEFAULTS = {
  install: true,
  bench: true,
  gate: false,
  reportDir: 'be-migration',
  timeout: 'wait-for-cleanup',
  airlockTransient: 'preserve',
  importStyle: 'packages',
  allowNodeMismatch: false,
} as const;

const UNKNOWN = (flag: string): string =>
  `Unknown option: ${flag}. Run better-effect --help for the options of upgrade.`;

describe('upgrade --polish parsing', () => {
  it('[PO-01] --polish and --polish=auto give the auto choice and each harness name gives itself', () => {
    expect(parseUpgradeArgs(['--polish'])).toStrictEqual({
      ok: true,
      options: { ...DEFAULTS, polishHarness: 'auto' },
    });
    expect(parseUpgradeArgs(['--polish=auto'])).toStrictEqual({
      ok: true,
      options: { ...DEFAULTS, polishHarness: 'auto' },
    });
    for (const name of HARNESS_ORDER) {
      expect(parseUpgradeArgs([`--polish=${name}`]), name).toStrictEqual({
        ok: true,
        options: { ...DEFAULTS, polishHarness: name },
      });
    }
  });

  it('[PO-01][regression] without a polish flag the options hold no polishHarness key', () => {
    const parsed = parseUpgradeArgs([]);
    expect(parsed).toStrictEqual({ ok: true, options: DEFAULTS });
    expect(parsed.ok && 'polishHarness' in parsed.options).toBe(false);
  });

  it('[PO-02] an unknown harness name and an empty value are refused with the hint', () => {
    expect(parseUpgradeArgs(['--polish=claude'])).toStrictEqual({
      ok: false,
      message: `Bad value for --polish: claude. ${HINT}`,
    });
    expect(parseUpgradeArgs(['--polish='])).toStrictEqual({
      ok: false,
      message: `Option --polish= needs a harness name. ${HINT}`,
    });
  });

  it('[PO-02][regression] --polish-rounds and --max-rounds stay unknown options', () => {
    for (const flag of ['--polish-rounds', '--max-rounds']) {
      const parsed = parseUpgradeArgs([flag, '3']);
      expect(parsed.ok, flag).toBe(false);
      expect(parsed, flag).toStrictEqual({
        ok: false,
        message: UNKNOWN(flag),
      });
    }
  });
});
