import { describe, expect, it } from '@rstest/core';
import { sampleAnswer, sampleFlags, SAMPLE_REPOSITORY } from '@better-effect/zf-testkit';
import { herdrHost } from '@better-effect/zf-session-host-herdr';
import { fakeHarness } from '@better-effect/zf-harness-contract/testkit';
import type { MachineReport } from '../src/checks.ts';
import { summaryLines } from '../src/summary.ts';
import type { SummaryInput } from '../src/summary.ts';
import { stageWarningsOf, stagesSuffixOf } from '../src/summary-stages.ts';

const REPORT: MachineReport = {
  lines: [],
  login: 'octo',
  coreVersion: '0.1.23',
  policy: undefined,
  usable: [
    {
      harness: fakeHarness('claude'),
      version: '2.1.352',
      offer: {
        kept: [
          { model: 'opus', vendor: 'Anthropic' },
          { model: 'sonnet', vendor: 'Anthropic' },
          { model: 'haiku', vendor: 'Anthropic' },
        ],
        dropped: [],
      },
    },
  ],
  telemetry: true,
};
const OPUS_STAGES = ['plan', 'plan-review', 'red-review', 'code-review'];

function input(over: Partial<SummaryInput> = {}): SummaryInput {
  return {
    report: REPORT,
    answer: sampleAnswer({
      lines: [
        { harness: 'claude', model: 'sonnet', workers: 9 },
        { harness: 'claude', model: 'opus', workers: 10, states: OPUS_STAGES },
        { harness: 'claude', model: 'sonnet', workers: 2, states: ['red', 'green'] },
      ],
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

describe('summary stages: unit tests generated from this BDD description: Given an answer whose lines may limit their workers to stages, When the start summary is built, Then each line with stages ends with its stages, a line with none is unchanged, the total counts all 21 workers, and a line whose stages leave nothing to pick, after the run flag and the no-decision list, gets a WARN line while the start goes on (AD-SUMS-01 to AD-SUMS-06)', () => {
  it('[AD-SUMS-01] a line with stages ends with the stages and a line with none stays as before (valid)', () => {
    const lines = summaryLines(input());
    expect(lines).toContain('claude  sonnet  Anthropic  x9');
    expect(lines).toContain(
      'claude  opus  Anthropic  x10  stages: plan, plan-review, red-review, code-review',
    );
    expect(lines).toContain('claude  sonnet  Anthropic  x2  stages: red, green');
    expect(lines).toContain('Workers: 21');
  });

  it('[AD-SUMS-02] an exact id of an offered family shows its vendor, and an id of no offered family shows unknown (valid, invalid)', () => {
    const answer = sampleAnswer({
      lines: [
        { harness: 'claude', model: 'claude-opus-5-5', workers: 1 },
        { harness: 'claude', model: 'fable', workers: 1 },
      ],
    });
    const lines = summaryLines(input({ answer }));
    expect(lines).toContain('claude  claude-opus-5-5  Anthropic  x1');
    expect(lines).toContain('claude  fable  unknown  x1');
  });

  it('[AD-SUMS-03] stages that leave nothing give one WARN line for the line, and a line that is fine gives none (exceptional)', () => {
    const answer = sampleAnswer({
      lines: [
        { harness: 'claude', model: 'sonnet', workers: 2, states: ['red', 'green'] },
        { harness: 'claude', model: 'haiku', workers: 3, states: ['decide'] },
      ],
    });
    expect(stageWarningsOf(answer, sampleFlags(), ['haiku'])).toStrictEqual([
      'WARN claude haiku: its stages leave no stage to pick, so its 3 slots pick nothing',
    ]);
    expect(stageWarningsOf(answer, sampleFlags(), [])).toStrictEqual([]);
  });

  it('[AD-SUMS-04] a run flag with no stage in common with the line gives the WARN line, and the summary still ends with the go-ahead lines (exceptional)', () => {
    const lines = summaryLines(input({ flags: sampleFlags({ states: ['merge'] }) }));
    const warns = lines.filter((line) => line.startsWith('WARN claude'));
    expect(warns).toHaveLength(2);
    expect(warns[0]).toContain('claude opus: its stages leave no stage to pick');
    expect(lines).toContain('States: merge');
    expect(lines.at(-1)).toContain('This run writes to');
  });

  it('[AD-SUMS-05] an empty list of stages gives the WARN line and an answer with no stages gives no WARN line (invalid, valid)', () => {
    const empty = sampleAnswer({
      lines: [{ harness: 'claude', model: 'opus', workers: 1, states: [] }],
    });
    expect(stageWarningsOf(empty, sampleFlags(), [])).toHaveLength(1);
    expect(stageWarningsOf(sampleAnswer(), sampleFlags(), [])).toStrictEqual([]);
    expect(
      summaryLines(input({ answer: sampleAnswer() })).some((line) =>
        line.startsWith('WARN claude'),
      ),
    ).toBe(false);
  });

  it('[AD-SUMS-06] stagesSuffixOf gives an empty text for a line with no stages and two spaces before the stages otherwise (valid)', () => {
    expect(stagesSuffixOf({ harness: 'claude', model: 'opus', workers: 1 })).toBe('');
    expect(
      stagesSuffixOf({ harness: 'claude', model: 'opus', workers: 1, states: ['merge'] }),
    ).toBe('  stages: merge');
  });
});
