import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import { isEventTitle } from '@better-effect/zf-process-rules';
import { checkNewIssue } from '../src/effect-checks.ts';
import { eventIssueProblem } from '../src/effect-event.ts';
import type { EffectOf } from '../src/effect-types.ts';
import { runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';

const BODIES = { 'b.md': 'The event body.' };
const REFUSED_TRACKING =
  'kind:tracking is not a label of a new issue. A new issue takes only priority:P1, priority:P2, priority:P3, scope:<name>, epic:<name>, system-change, kind:decision, stage:decide and decided-by:models';
const NO_DECISION =
  'an event issue is no decision issue: it takes no kind:decision and no stage:decide';
const NEAR_MISSES = ['Event: X', ' event: X', 'event:X', 'events: X', 'the event: X'] as const;

function filing(title: string, labels: readonly string[]): EffectOf<'file-issue'> {
  return { kind: 'file-issue', id: 'f1', title, bodyFile: 'b.md', labels: [...labels] };
}

function benchOf(title: string, labels: readonly string[]): Bench {
  return seedBench({ state: 'plan', effects: [filing(title, labels)] });
}

function filedLabels(bench: Bench): readonly unknown[] {
  return bench.tracker.calls
    .filter((call) => call.method === 'fileIssue')
    .map((call) => {
      const [input] = call.args;
      return isRecord(input) ? input['labels'] : undefined;
    });
}

async function filedBy(title: string, labels: readonly string[]): Promise<readonly unknown[]> {
  const bench = benchOf(title, labels);
  await runBench(bench, BODIES);
  return filedLabels(bench);
}

describe('the label of a new event issue', () => {
  it('[EVI-01] a filed event issue gets kind:tracking after the asked labels and no stage label (valid)', async () => {
    expect(await filedBy('event: X', ['scope:tools'])).toStrictEqual([
      ['scope:tools', 'kind:tracking'],
    ]);
  });

  it('[EVI-02] a filed event issue with no asked label has only kind:tracking (valid)', async () => {
    expect(await filedBy('event: X', [])).toStrictEqual([['kind:tracking']]);
  });

  it('[EVI-03] a result that asks for kind:tracking on an event issue is accepted and the issue holds it once, in the asked place (valid)', async () => {
    expect(checkNewIssue(filing('event: X', ['kind:tracking']), [])).toBeUndefined();
    expect(await filedBy('event: X', ['kind:tracking', 'scope:tools'])).toStrictEqual([
      ['kind:tracking', 'scope:tools'],
    ]);
  });

  it('[EVI-04] [regression] kind:tracking on another title is refused with the message of today (invalid)', () => {
    expect(checkNewIssue(filing('A follow-up', ['kind:tracking']), [])).toBe(REFUSED_TRACKING);
  });

  it('[EVI-05] a title that only comes near the prefix is no event title, gets no label and may not ask for it (invalid)', async () => {
    expect(isEventTitle('event: X')).toBe(true);
    for (const title of NEAR_MISSES) {
      expect(isEventTitle(title)).toBe(false);
      expect(checkNewIssue(filing(title, ['kind:tracking']), [])).toBe(REFUSED_TRACKING);
      expect(await filedBy(title, [])).toStrictEqual([[]]);
    }
  });

  it('[EVI-06] [regression] an event title does not open the list for other labels (invalid)', () => {
    for (const label of ['kind:sweep-log', 'kind:tracking-x', 'stage:plan']) {
      expect(checkNewIssue(filing('event: X', [label]), [])).toBe(
        REFUSED_TRACKING.replace('kind:tracking', label),
      );
    }
  });

  it('[EVI-07] an event issue that asks to be a decision issue is refused and told why (invalid)', () => {
    const pair = ['kind:decision', 'stage:decide'];
    expect(checkNewIssue(filing('event: X', pair), [])).toBe(NO_DECISION);
    for (const labels of [['kind:decision'], ['stage:decide'], pair]) {
      expect(eventIssueProblem(filing('event: X', labels))).toBe(NO_DECISION);
      expect(eventIssueProblem(filing('A follow-up', labels))).toBeUndefined();
    }
    expect(eventIssueProblem(filing('event: X', ['scope:tools']))).toBeUndefined();
  });

  it('[EVI-08] a lost answer of the create is read back and the event issue is not filed twice (exceptional)', async () => {
    const bench = benchOf('event: X', []);
    bench.tracker.failNext('fileIssue', 'ambiguous-write', { applied: true });
    const end = await runBench(bench, BODIES);
    expect(end.kind).toBe('done');
    expect(filedLabels(bench)).toStrictEqual([['kind:tracking']]);
  });

  it('[EVI-09] [regression] an issue with another title gets exactly the asked labels in their order (valid)', async () => {
    const asked = ['scope:tools', 'priority:P2', 'epic:runner'];
    expect(await filedBy('A follow-up', asked)).toStrictEqual([asked]);
  });
});
