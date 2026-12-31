import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { ResultEffect, TrackerComment } from '@better-effect/zf-model';
import { claimComment, runBench, seedBench } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';
import {
  again,
  BODIES,
  GOOD_STATUS,
  noWhenVerdictPosted,
  PULL,
  review,
  reviewSeed,
  status,
  swap,
  verdict,
  VERDICT_BODY,
  writes,
} from './review-kit.ts';

const OWN_ID = 7_913_430_722;
const FIRST_TWO: readonly ResultEffect[] = [review, verdict];
const ALL_FOUR: readonly ResultEffect[] = [review, verdict, status(GOOD_STATUS), swap];

function ledgerOf(bench: Bench): readonly Record<string, unknown>[] {
  return (bench.files.runFiles()[`${bench.runDir}/effects.jsonl`] ?? '')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line): Record<string, unknown> => {
      const parsed: unknown = JSON.parse(line);
      return typeof parsed === 'object' && parsed !== null ? { ...parsed } : {};
    });
}

function unverifiedOf(bench: Bench): readonly number[] {
  return bench.log.events
    .filter((event) => event.event === 'applied-effect-unverified')
    .map((event) => Number(event.detail?.['index']));
}

function foreignVerdict(id: number): TrackerComment {
  return {
    ...claimComment(id),
    author: 'someone',
    createdAt: '2026-12-18T10:00:10Z',
    updatedAt: '2026-12-18T10:00:10Z',
    body: VERDICT_BODY,
  };
}

async function twoDone() {
  const bench = seedBench(reviewSeed(FIRST_TWO));
  const deps = { ...bench.deps, eligibility: noWhenVerdictPosted() };
  const end = await runBench({ ...bench, deps }, BODIES);
  expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
  return { bench, deps };
}

describe('resumed apply: unit tests generated from this BDD description: Given a run that already applied some effects of its result, When the result is applied again after a refusal or a restart, Then the guard judges the item as it stood before the own writes, an applied effect is not written twice, a changed applied effect is refused with its index, an applied effect of a ledger without a signature is accepted by its kind with an event, and a foreign change still stops the run', () => {
  it('[RSA-01] the live sequence: effects 0 and 1 are done and the fixed effects 2 and 3 are applied without a not-eligible failure (valid)', async () => {
    const { bench, deps } = await twoDone();
    const end = await again(bench, ALL_FOUR, deps);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 4 });
    expect(writes(bench)).toStrictEqual([
      'postReview',
      'postComment',
      'setVerdictStatus',
      'swapLabel',
      'labelPull',
    ]);
    expect(bench.tracker.statuses()).toHaveLength(1);
  });

  it('[RSA-02] an item that is not eligible before any own write still fails with not-eligible (invalid)', async () => {
    const bench = seedBench(reviewSeed(ALL_FOUR));
    bench.tracker.addComment(PULL, {
      ...foreignVerdict(5001),
      createdAt: '2026-12-18T09:00:00Z',
      updatedAt: '2026-12-18T09:00:00Z',
    });
    const deps = { ...bench.deps, eligibility: noWhenVerdictPosted() };
    const end = await runBench({ ...bench, deps }, BODIES);
    expect(end).toMatchObject({ kind: 'failed', cause: 'not-eligible' });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[RSA-03] a foreign verdict after the claim still gives item-changed after own writes (invalid)', async () => {
    const { bench, deps } = await twoDone();
    bench.tracker.addComment(PULL, foreignVerdict(5002));
    const end = await again(bench, ALL_FOUR, deps);
    expect(end).toMatchObject({ kind: 'failed', cause: 'item-changed' });
    expect(writes(bench)).toStrictEqual(['postReview', 'postComment']);
  });

  it('[RSA-04] a foreign verdict next to the own one is still seen by the eligibility (invalid)', async () => {
    const { bench, deps } = await twoDone();
    bench.tracker.addComment(PULL, { ...foreignVerdict(5003), author: 'octo' });
    const end = await again(bench, ALL_FOUR, deps);
    expect(end).toMatchObject({ kind: 'failed', cause: 'not-eligible' });
  });

  it('[RSA-05] applied effects that stay as they were are not written twice (valid)', async () => {
    const { bench, deps } = await twoDone();
    await again(bench, ALL_FOUR, deps);
    expect(writes(bench).filter((name) => name === 'postComment')).toHaveLength(1);
    expect(writes(bench).filter((name) => name === 'postReview')).toHaveLength(1);
  });

  it('[RSA-06] a changed body file of an applied effect is refused with its index and nothing is written (invalid)', async () => {
    const { bench, deps } = await twoDone();
    await run(bench.files.runs.write(bench.runDir, 'bodies/verdict.md', `${VERDICT_BODY}\nmore`));
    const before = writes(bench);
    const end = await again(bench, ALL_FOUR, deps);
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 1,
      why: 'effect 1 is already applied: keep it in the result as it was',
    });
    expect(writes(bench)).toStrictEqual(before);
  });

  it('[RSA-07] a changed kind of an applied effect is refused with its index (invalid)', async () => {
    const { bench, deps } = await twoDone();
    const end = await again(bench, [review, status(GOOD_STATUS), swap], deps);
    expect(end).toMatchObject({ kind: 'refused', index: 1 });
  });

  it('[RSA-08] a result that drops an applied effect is refused with its index (exceptional)', async () => {
    const { bench, deps } = await twoDone();
    const end = await again(bench, [review], deps);
    expect(end).toMatchObject({ kind: 'refused', index: 1 });
  });

  it('[RSA-09] a restart with the ledger of two done effects and no applied file finds them by their receipts (exceptional)', async () => {
    const bench = seedBench(reviewSeed(ALL_FOUR));
    bench.tracker.addComment(PULL, {
      ...claimComment(OWN_ID),
      author: 'octo',
      createdAt: '2026-12-21T13:22:17Z',
      updatedAt: '2026-12-21T13:22:17Z',
      body: VERDICT_BODY,
      url: `https://github.com/b/e/pull/${String(PULL)}#issuecomment-${String(OWN_ID)}`,
    });
    const lines = [
      { index: 0, phase: 'done', kind: 'review', at: 't', receipt: {} },
      {
        index: 1,
        phase: 'done',
        kind: 'comment',
        at: 't',
        receipt: {
          comment: OWN_ID,
          url: `https://github.com/b/e/pull/${String(PULL)}#issuecomment-${String(OWN_ID)}`,
        },
      },
    ];
    await run(
      bench.files.runs.write(
        bench.runDir,
        'effects.jsonl',
        `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`,
      ),
    );
    const deps = { ...bench.deps, eligibility: noWhenVerdictPosted() };
    const end = await runBench({ ...bench, deps }, BODIES);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 4 });
    expect(writes(bench)).toStrictEqual(['setVerdictStatus', 'swapLabel', 'labelPull']);
    expect(unverifiedOf(bench)).toStrictEqual([0, 1]);
  });

  it('[RSA-10] the intent line of an effect holds its signature, the done line holds none, and no applied file is written (valid)', async () => {
    const { bench } = await twoDone();
    const lines = ledgerOf(bench);
    expect(lines.map((line) => `${String(line['index'])}:${String(line['phase'])}`)).toStrictEqual([
      '0:intent',
      '0:done',
      '1:intent',
      '1:done',
    ]);
    for (const line of lines) {
      expect(typeof line['sig'] === 'string' ? line['sig'] : '').toMatch(
        line['phase'] === 'intent' ? /^[0-9a-f]{64}$/u : /^$/u,
      );
    }
    expect(bench.files.runFiles()[`${bench.runDir}/effects-applied.jsonl`]).toBeUndefined();
    expect(unverifiedOf(bench)).toStrictEqual([]);
  });

  it('[RSA-11] a crash after the intent line and before the done line: the resume lands the effect by its intent, and a changed body is refused with the signature of the intent (exceptional)', async () => {
    const { bench } = await twoDone();
    const kept = ledgerOf(bench).filter(
      (line) => !(line['index'] === 1 && line['phase'] === 'done'),
    );
    await run(
      bench.files.runs.write(
        bench.runDir,
        'effects.jsonl',
        `${kept.map((line) => JSON.stringify(line)).join('\n')}\n`,
      ),
    );
    await run(
      bench.cell.update((state) => ({
        ...state,
        slots: state.slots.map((slot) =>
          slot.run === null ? slot : { ...slot, run: { ...slot.run, effectsDone: 1 } },
        ),
      })),
    );
    const resumed = await again(bench, FIRST_TWO);
    expect(resumed).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(writes(bench)).toStrictEqual(['postReview', 'postComment']);
    expect(ledgerOf(bench).filter((line) => line['phase'] === 'done')).toHaveLength(2);
    await run(bench.files.runs.write(bench.runDir, 'bodies/verdict.md', `${VERDICT_BODY}\nmore`));
    const changed = await again(bench, FIRST_TWO);
    expect(changed).toStrictEqual({
      kind: 'refused',
      index: 1,
      why: 'effect 1 is already applied: keep it in the result as it was',
    });
    expect(unverifiedOf(bench)).toStrictEqual([]);
  });

  it('[RSA-12] a ledger from before the signatures cannot prove an applied effect unchanged: the kind must match, the effect is not written again, and the event names the index (exceptional)', async () => {
    const { bench, deps } = await twoDone();
    const bare = ledgerOf(bench).map((line) =>
      Object.fromEntries(Object.entries(line).filter(([key]) => key !== 'sig')),
    );
    await run(
      bench.files.runs.write(
        bench.runDir,
        'effects.jsonl',
        `${bare.map((line) => JSON.stringify(line)).join('\n')}\n`,
      ),
    );
    await run(bench.files.runs.write(bench.runDir, 'bodies/verdict.md', `${VERDICT_BODY}\nmore`));
    const before = writes(bench);
    const end = await again(bench, FIRST_TWO, deps);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(writes(bench)).toStrictEqual(before);
    expect(unverifiedOf(bench)).toStrictEqual([0, 1]);
    const other = await again(bench, [review, status(GOOD_STATUS)], deps);
    expect(other).toMatchObject({ kind: 'refused', index: 1 });
  });
});
