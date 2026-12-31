import { describe, expect, it } from '@rstest/core';
import type { ResultEffect } from '@better-effect/zf-model';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import { postedKeys } from '../src/effect-gather.ts';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';

const BODY = 'bodies/0.md';
const NOTE: ResultEffect = { kind: 'comment', on: 'issue', marker: 'none', bodyFile: BODY };
const BACK: ResultEffect = {
  kind: 'swap-state-label',
  from: 'green',
  to: 'red-review',
  row: 'stop-frozen-commit-missing',
};

describe('a plain comment as the event of a row: unit tests generated from this BDD description: Given a green item with no approving verdict for its frozen commit, When the result holds a comment with the marker none and then the swap of the row stop-frozen-commit-missing, Then the item goes to red review (PCE-01); When the comment is missing or comes after the swap, Then the swap is refused (PCE-02); an unknown marker and an effect of another kind post no event (PCE-03)', () => {
  it('[PCE-01] the comment and then the swap move the item to red review (valid)', async () => {
    const bench = seedBench({ state: 'green', effects: [NOTE, BACK] });
    const end = await runBench(bench, { [BODY]: 'No approving test verdict names the commit.' });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:red-review']);
  });

  it('[PCE-02] the swap with no comment before it is refused and the label stays (invalid)', async () => {
    for (const effects of [[BACK], [BACK, NOTE]]) {
      const bench = seedBench({ state: 'green', effects });
      const end = await runBench(bench, { [BODY]: 'No approving test verdict names the commit.' });
      expect(end).toMatchObject({ kind: 'refused', index: 0 });
      expect(end.kind === 'refused' ? end.why : '').toContain('needs the event none first');
      expect(bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(['stage:green']);
    }
  });

  it('[PCE-03] an unknown marker, a push and an empty list post no event, and none stands in its place (exceptional)', () => {
    const odd: ResultEffect = { kind: 'comment', on: 'issue', marker: 'no-such', bodyFile: BODY };
    expect(postedKeys([])).toStrictEqual([]);
    expect(postedKeys([odd, { kind: 'push' }])).toStrictEqual([]);
    expect(postedKeys([{ kind: 'push' }, NOTE])).toStrictEqual(['none']);
  });
});
