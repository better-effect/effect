import { describe, expect, it } from '@rstest/core';
import { sampleAnswer, sampleFlags, SAMPLE_REPOSITORY } from '@better-effect/zf-testkit';
import { herdrHost } from '@better-effect/zf-session-host-herdr';
import { fakeHarness } from '@better-effect/zf-harness-contract/testkit';
import type { MachineReport } from '../src/checks.ts';
import { NO_CAP, summaryLines } from '../src/summary.ts';
import type { SummaryInput } from '../src/summary.ts';

const REPORT: MachineReport = {
  lines: [],
  login: 'octo',
  coreVersion: '0.1.23',
  policy: undefined,
  usable: [
    {
      harness: fakeHarness('claude'),
      version: '2.1.352',
      offer: { kept: [{ model: 'claude-sonnet-5-5', vendor: 'Anthropic' }], dropped: [] },
    },
  ],
  telemetry: true,
};

function input(over: Partial<SummaryInput> = {}): SummaryInput {
  return {
    report: REPORT,
    answer: sampleAnswer({
      lines: [{ harness: 'claude', model: 'claude-sonnet-5-5', workers: 1 }],
    }),
    slots: ['mbp-worker-1'],
    flags: sampleFlags(),
    hold: undefined,
    repository: SAMPLE_REPOSITORY,
    host: herdrHost,
    placement: undefined,
    notices: [],
    ...over,
  };
}

function decideOf(over: Partial<SummaryInput> = {}): readonly string[] {
  return summaryLines(input(over)).filter((line) => line.startsWith('Decide:'));
}

describe('summary decide line: unit tests generated from this BDD description: Given the models that the config excludes from decide, When the start summary is built, Then it prints one line "Decide: these models take no decision: <list>" before the caps when the list is not empty, and no such line for a missing or an empty list (AD-SUMD-01 to AD-SUMD-04), and with the quorum top-models one line names the top models, or says that the vendor rule holds because models.md names none (AD-SUMD-05)', () => {
  it('[AD-SUMD-01] one excluded model gives one line that names it (valid)', () => {
    expect(decideOf({ noDecision: ['claude-haiku-5-5'] })).toStrictEqual([
      'Decide: these models take no decision: claude-haiku-5-5',
    ]);
  });

  it('[AD-SUMD-02] several excluded models are joined by a comma and a space, in the order of the list (valid)', () => {
    expect(decideOf({ noDecision: ['claude-haiku-5-5', 'gpt-6-luna'] })).toStrictEqual([
      'Decide: these models take no decision: claude-haiku-5-5, gpt-6-luna',
    ]);
  });

  it('[AD-SUMD-03] a missing or an empty list prints no line (invalid)', () => {
    expect(decideOf()).toStrictEqual([]);
    expect(decideOf({ noDecision: [] })).toStrictEqual([]);
  });

  it('[AD-SUMD-05] the quorum top-models prints its rule, a setup file with no top model prints the rule in force, and the vendor rule prints nothing (valid, exceptional)', () => {
    expect(
      decideOf({ decideQuorum: { name: 'top-models', topModels: ['opus', 'astra'] } }),
    ).toStrictEqual([
      'Decide: the quorum is two picks of two workers on top models, not the asker: opus, astra',
    ]);
    expect(decideOf({ decideQuorum: { name: 'top-models', topModels: undefined } })).toStrictEqual([
      'Decide: models.md names no top model, so the quorum is two picks of two vendors, none of them the vendor of the asker',
    ]);
    for (const name of ['vendors', undefined] as const) {
      expect(decideOf({ decideQuorum: { name, topModels: undefined } })).toStrictEqual([]);
    }
  });

  it('[AD-SUMD-04] the line stands after the States line and before the cap lines, also in a dry run (exceptional)', () => {
    for (const flags of [
      sampleFlags({ states: ['red'] }),
      sampleFlags({ states: ['red'], dryRun: true }),
    ]) {
      const lines = summaryLines(input({ flags, noDecision: ['claude-haiku-5-5'] }));
      const at = lines.findIndex((line) => line.startsWith('Decide:'));
      expect(lines[at - 1]).toBe('States: red');
      expect(lines[at + 1]).toBe(NO_CAP);
    }
  });
});
