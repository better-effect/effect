import { describe, expect, it } from '@rstest/core';
import { err, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '@better-effect/zf-model';
import type { FailureClass, ResultEffect } from '@better-effect/zf-model';
import { ledgerOf } from '@better-effect/zf-state';
import { SAMPLE_ISSUE, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { runEffects } from '../src/effects.ts';
import { ownershipGate } from '../src/effect-own.ts';
import { writeRetrying } from '../src/effect-retry.ts';
import { readBack } from '../src/effect-back.ts';
import { dropIntent } from '../src/ledger-safe.ts';
import type { EffectDeps, EffectEnd, WriteJob } from '../src/effect-types.ts';
import { runBench, seedBench, writeBodies } from '../src/testkit/effects-bench.ts';
import type { Bench } from '../src/testkit/effects-bench.ts';

const BODY = 'bodies/0.md';
const CLOSES = `Closes #${String(SAMPLE_ISSUE)}`;
const OPEN_PR: ResultEffect = { kind: 'open-pr', draft: true, bodyFile: BODY };
const LABEL: ResultEffect = { kind: 'add-label', label: 'wait:owner' };
const CLOSE: ResultEffect = { kind: 'close-issue', reason: 'completed', comment: 'Verified.' };
const SWAP: ResultEffect = {
  kind: 'swap-state-label',
  from: 'plan',
  to: 'plan-review',
  row: 'plan-handoff',
};
const LABEL_KEY = `${String(SAMPLE_ISSUE)}.add-label-0`;

type Method = 'openPull' | 'addLabel' | 'closeIssue' | 'removeLabel' | 'createRef';

function failure(refused: TrackerError['refused'], cls: FailureClass = 'rate-limited') {
  return new TrackerError({
    message: 'limit',
    class: cls,
    status: undefined,
    write: true,
    retryAfterMs: 60_000,
    refused,
  });
}

function failing(bench: Bench, method: Method, errors: TrackerError[]): EffectDeps {
  const { tracker } = bench.deps;
  const over =
    <A extends readonly unknown[], B>(real: (...args: A) => Op<B, TrackerError>) =>
    (...args: A): Op<B, TrackerError> => {
      const error = errors.shift();
      return error === undefined ? real(...args) : async () => Promise.resolve(err(error));
    };
  const patch = {
    openPull: over(tracker.openPull),
    addLabel: over(tracker.addLabel),
    closeIssue: over(tracker.closeIssue),
    removeLabel: over(tracker.removeLabel),
    createRef: over(tracker.createRef),
  };
  return { ...bench.deps, tracker: { ...tracker, [method]: patch[method] } };
}

function jobOf(bench: Bench, d: EffectDeps, effect: ResultEffect): WriteJob {
  return {
    d,
    i: bench.input,
    index: 0,
    effect,
    body: '',
    refs: { issues: new Map(), urls: new Map() },
    pull: undefined,
    prHead: undefined,
  };
}

async function ended(bench: Bench, deps: EffectDeps): Promise<EffectEnd | string> {
  const done = await run(runEffects(deps, bench.input));
  return done.kind === 'ok' ? done.value : done.kind;
}

function lateOwner(bench: Bench): EffectDeps {
  const { tracker } = bench.deps;
  const comments = tracker.comments;
  return {
    ...bench.deps,
    tracker: {
      ...tracker,
      comments: (...args) =>
        intentsOf(bench) > 0
          ? async () => Promise.resolve(err(failure('paused')))
          : comments(...args),
    },
    standing: () => 'lost',
  };
}

function intentsOf(bench: Bench): number {
  return ledgerOf(bench.files.runFiles()[`${bench.runDir}/effects.jsonl`]).filter(
    (entry) => entry.phase === 'intent',
  ).length;
}

async function sweptBench(labels: readonly string[]): Promise<Bench> {
  const bench = seedBench({ state: 'plan', labels: [...labels], effects: [SWAP] });
  const intent = { index: 0, phase: 'intent', kind: SWAP.kind, at: 'a', receipt: {} };
  await writeBodies(bench, { 'effects.jsonl': `${JSON.stringify(intent)}\n` });
  return bench;
}

function stagesOf(bench: Bench): readonly string[] {
  return bench.tracker.labelsOf(SAMPLE_ISSUE).filter((label) => label.startsWith('stage:'));
}

async function redBench(): Promise<Bench> {
  const bench = seedBench({ state: 'red', effects: [OPEN_PR] });
  await writeBodies(bench, { [BODY]: CLOSES });
  return bench;
}

function labelBench(): Bench {
  return seedBench({ state: 'decide', labels: ['stage:decide'], effects: [LABEL] });
}

async function openByOther(bench: Bench): Promise<void> {
  const made = await run(
    bench.tracker.openPull({
      branch: `issue-${String(SAMPLE_ISSUE)}`,
      title: 'of a person',
      body: CLOSES,
      draft: false,
    }),
  );
  expect(made.kind).toBe('ok');
}

describe('writes that were never sent: unit tests generated from this BDD description: Given an effect whose write the lane, a pause or a low budget refuses before it is sent, When the finish waits and applies the effects again, Then no intent and no attempt of that call is left, so a pull request that a person opened meanwhile is refused and not taken as the own one (UWR-01, UWR-02), a write whose answer was lost keeps its intent (UWR-03), an earlier intent stays when a later try is refused (UWR-04), the full budget is left for the first real send and sent attempts still count (UWR-05, UWR-06), an effect that was sent in part counts as sent (UWR-07, UWR-11), only the newest intent of the index is dropped (UWR-08), and the create of a missing claim ref is tried again when it was refused (UWR-09), and with no other PR the run opens its own (UWR-10); a machine that has no gh leaves no trace either, but ends the run as blocked (UWR-12); a label swap whose cleanup was refused is not complete while another stage label stands, so the next finish does the cleanup (UWR-14, UWR-15), also when it is refused again (UWR-16), and a cleanup that removed one label before a refusal counts as sent (UWR-17); a resumed cleanup removes nothing and does not succeed when the target stage is gone (UWR-18) or the item cannot be read (UWR-19); a move to a third stage after the swap gets no further write (UWR-20), a swap goes out only from the source stage, and a landed one is only cleaned up (UWR-21), and a claim ref that is gone waits for the next gate when the head of main cannot be read (UWR-4976-1)', () => {
  it('[UWR-01] a refused open-pr leaves no intent, and a PR that a person opens during the wait is refused and not recorded (exceptional)', async () => {
    for (const refused of ['lane', 'paused', 'budget-low'] as const) {
      const bench = await redBench();
      expect(await ended(bench, failing(bench, 'openPull', [failure(refused)]))).toMatchObject({
        kind: 'kept',
        cause: 'rate-limited',
        retryAfterMs: 60_000,
      });
      expect(intentsOf(bench)).toBe(0);
      expect(bench.attempts.counts()).toStrictEqual({});
      await openByOther(bench);
      expect(await ended(bench, bench.deps)).toMatchObject({ kind: 'refused', index: 0 });
      expect(bench.cell.get().slots[0]?.run?.effectsDone).toBe(0);
      expect(bench.cell.get().counters.prsOpened).toBe(0);
    }
  });

  it('[UWR-02] an open-pr that GitHub refuses with a rate limit opened nothing: no intent stays, and the attempts count (exceptional)', async () => {
    const bench = await redBench();
    const limits = [failure(undefined), failure(undefined), failure(undefined)];
    expect(await ended(bench, failing(bench, 'openPull', limits))).toMatchObject({ kind: 'kept' });
    expect(intentsOf(bench)).toBe(0);
    expect(bench.attempts.counts()).toStrictEqual({ [`${String(SAMPLE_ISSUE)}.open-pr-0`]: 3 });
    await openByOther(bench);
    expect(await ended(bench, bench.deps)).toMatchObject({ kind: 'refused', index: 0 });
  });

  it('[UWR-03] an open-pr whose answer was lost before a refusal keeps its intent, and the PR that it opened is found (valid)', async () => {
    const bench = await redBench();
    const errors = [failure(undefined, 'ambiguous-write'), failure('lane')];
    expect(await ended(bench, failing(bench, 'openPull', errors))).toMatchObject({ kind: 'kept' });
    expect(intentsOf(bench)).toBe(1);
    await openByOther(bench);
    expect(await ended(bench, bench.deps)).toMatchObject({ kind: 'done' });
  });

  it('[UWR-04] an intent of an earlier send stays when the next finish is refused before its send (valid)', async () => {
    const bench = labelBench();
    const outages = [1, 2, 3].map(() => failure(undefined, 'outage'));
    expect(await ended(bench, failing(bench, 'addLabel', outages))).toMatchObject({ kind: 'kept' });
    expect(intentsOf(bench)).toBe(1);
    expect(await ended(bench, failing(bench, 'addLabel', [failure('lane')]))).toMatchObject({
      kind: 'kept',
      cause: 'rate-limited',
    });
    expect(intentsOf(bench)).toBe(1);
    expect(bench.attempts.counts()).toStrictEqual({ [LABEL_KEY]: 3 });
  });

  it('[UWR-05] two refusals take nothing from the budget: an outage after them is still tried again (valid)', async () => {
    const bench = labelBench();
    for (let each = 0; each < 2; each += 1) {
      await ended(bench, failing(bench, 'addLabel', [failure('lane')]));
    }
    expect(bench.attempts.counts()).toStrictEqual({});
    const outages = [failure(undefined, 'outage'), failure(undefined, 'outage')];
    expect(await ended(bench, failing(bench, 'addLabel', outages))).toMatchObject({ kind: 'done' });
  });

  it('[UWR-06] a refusal after two sent tries keeps the count of the two (valid)', async () => {
    const bench = labelBench();
    const errors = [failure(undefined, 'outage'), failure(undefined, 'outage'), failure('paused')];
    expect(await ended(bench, failing(bench, 'addLabel', errors))).toMatchObject({ kind: 'kept' });
    expect(bench.attempts.counts()).toStrictEqual({ [LABEL_KEY]: 2 });
    expect(intentsOf(bench)).toBe(1);
  });

  it('[UWR-07] a close after its comment landed and the cleanup after a label swap are refused: the effect is part sent, one attempt counts and no inline try follows (exceptional)', async () => {
    const parts: readonly (readonly [ResultEffect, Method])[] = [
      [CLOSE, 'closeIssue'],
      [SWAP, 'removeLabel'],
    ];
    for (const [effect, method] of parts) {
      const bench = seedBench({ state: 'plan', labels: ['stage:plan', 'stage:red'] });
      const errors = [failure('lane'), failure('lane')];
      const job = jobOf(bench, failing(bench, method, errors), effect);
      expect(await run(writeRetrying(job, 'part-0'))).toMatchObject({
        kind: 'ok',
        value: { kind: 'used-up', cls: 'rate-limited', attempts: 1, unwritten: false },
      });
      expect(errors).toHaveLength(1);
      expect(bench.attempts.counts()).toStrictEqual({ [`${String(SAMPLE_ISSUE)}.part-0`]: 1 });
    }
  });

  it('[UWR-11] a close that is refused when its comment stands from an earlier try sent nothing now (valid)', async () => {
    const bench = seedBench({ state: 'plan' });
    const errors = [failure('lane'), failure('lane')];
    const job = jobOf(bench, failing(bench, 'closeIssue', errors), CLOSE);
    await run(writeRetrying(job, 'part-0'));
    expect(await run(writeRetrying(job, 'part-0'))).toMatchObject({
      kind: 'ok',
      value: { kind: 'used-up', attempts: 1, unwritten: true },
    });
  });

  it('[UWR-08] dropIntent newest drops the last intent of the index only, and a ledger without one stays as it is (valid, invalid)', async () => {
    const bench = labelBench();
    const line = (index: number, at: string): string =>
      `${JSON.stringify({ index, phase: 'intent', kind: 'add-label', at, receipt: {} })}\n`;
    const text = `${line(0, 'a')}${line(0, 'b')}${line(1, 'c')}`;
    await writeBodies(bench, { 'effects.jsonl': text });
    const drop = async (index: number): Promise<string | undefined> => {
      await run(dropIntent(bench.files.runs, SAMPLE_RUN_DIR, index, 'newest'));
      return bench.files.runFiles()[`${SAMPLE_RUN_DIR}/effects.jsonl`];
    };
    expect(await drop(5)).toBe(text);
    expect(await drop(0)).toBe(`${line(0, 'a')}${line(1, 'c')}`);
  });

  it('[UWR-09] a create of the claim ref that was never sent is tried again at the next gate, and a sent one is not (exceptional)', async () => {
    for (const [refused, done] of [
      ['lane', false],
      [undefined, true],
    ] as const) {
      const bench = seedBench({ state: 'decide', refs: [] });
      const backed = { done: false };
      const deps = failing(bench, 'createRef', [failure(refused)]);
      await run(ownershipGate(deps, bench.input.run, backed));
      expect(backed.done).toBe(done);
    }
  });

  it('[UWR-4976-1] a claim ref that is gone is not created again when the head of main cannot be read, and the next gate creates it (exceptional)', async () => {
    const bench = seedBench({ state: 'decide', refs: [] });
    const backed = { done: false };
    bench.git.failNext('remoteHead', '', 'git ls-remote: timed out');
    await run(ownershipGate(bench.deps, bench.input.run, backed));
    expect(backed.done).toBe(false);
    expect(bench.tracker.refs()).toStrictEqual([]);
    await run(ownershipGate(bench.deps, bench.input.run, backed));
    expect(backed.done).toBe(true);
    expect(bench.tracker.refs()).toContain(bench.input.run.claimRef);
  });

  it('[UWR-10] a refused open-pr is opened by the run itself when nobody took the branch meanwhile (valid)', async () => {
    const bench = await redBench();
    await ended(bench, failing(bench, 'openPull', [failure('lane')]));
    expect(await runBench(bench)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(bench.cell.get().counters.prsOpened).toBe(1);
  });

  it('[UWR-12] an open-pr that this machine could not start leaves no trace and ends the run as blocked, not as a wait (exceptional)', async () => {
    const bench = await redBench();
    const deps = failing(bench, 'openPull', [failure('local', 'unrecognized')]);
    expect(await ended(bench, deps)).toMatchObject({ kind: 'blocked', cause: 'unrecognized' });
    expect(intentsOf(bench)).toBe(0);
    expect(bench.attempts.counts()).toStrictEqual({});
    await openByOther(bench);
    expect(await ended(bench, bench.deps)).toMatchObject({ kind: 'refused', index: 0 });
  });

  it('[UWR-13] an owner that cannot be read right before the first send ends with no write and leaves no intent (exceptional)', async () => {
    const bench = await redBench();
    const end = await ended(bench, lateOwner(bench));
    expect(end).toMatchObject({ kind: 'failed-no-write', index: 0 });
    expect(bench.tracker.calls.some((call) => call.method === 'openPull')).toBe(false);
    expect(intentsOf(bench)).toBe(0);
  });

  it('[UWR-14] a swap that landed with its cleanup refused removes the other stage label at the next finish (exceptional)', async () => {
    const bench = await sweptBench(['stage:plan-review', 'stage:red']);
    expect(await ended(bench, bench.deps)).toMatchObject({ kind: 'done', effectsDone: 1 });
    expect(stagesOf(bench)).toStrictEqual(['stage:plan-review']);
  });

  it('[UWR-15] a swap reads back as done only when its target is the one stage label (valid, invalid)', async () => {
    for (const [labels, done] of [
      [['stage:plan-review'], true],
      [['stage:plan-review', 'stage:red'], false],
      [['stage:plan'], false],
    ] as const) {
      const bench = seedBench({ state: 'plan', labels: [...labels] });
      const back = await run(readBack(jobOf(bench, bench.deps, SWAP)));
      expect(back).toStrictEqual({ kind: 'ok', value: done ? {} : undefined });
    }
  });

  it('[UWR-16] a cleanup that is refused a second time stays open and keeps the intent (exceptional)', async () => {
    const bench = await sweptBench(['stage:plan-review', 'stage:red']);
    const refused = failing(bench, 'removeLabel', [failure('lane')]);
    expect(await ended(bench, refused)).toMatchObject({ kind: 'kept', cause: 'rate-limited' });
    expect(bench.cell.get().slots[0]?.run?.effectsDone).toBe(0);
    expect(intentsOf(bench)).toBe(1);
    expect(await ended(bench, bench.deps)).toMatchObject({ kind: 'done' });
    expect(stagesOf(bench)).toStrictEqual(['stage:plan-review']);
  });

  it('[UWR-17] a resumed cleanup that is refused after one removal counts as sent in part (exceptional)', async () => {
    const bench = await sweptBench(['stage:plan-review', 'stage:red', 'stage:green']);
    const { tracker } = bench.deps;
    let removals = 0;
    const removeLabel = (n: number, label: string) => {
      removals += 1;
      return removals === 1
        ? tracker.removeLabel(n, label)
        : async () => Promise.resolve(err(failure('lane')));
    };
    const deps = { ...bench.deps, tracker: { ...tracker, removeLabel } };
    expect(await ended(bench, deps)).toMatchObject({ kind: 'kept', cause: 'rate-limited' });
    expect(bench.attempts.counts()).toStrictEqual({
      [`${String(SAMPLE_ISSUE)}.swap-state-label-0`]: 1,
    });
    expect(intentsOf(bench)).toBe(2);
    expect(await ended(bench, bench.deps)).toMatchObject({ kind: 'done' });
    expect(stagesOf(bench)).toStrictEqual(['stage:plan-review']);
  });

  it('[UWR-18] a resumed cleanup removes nothing when another actor moved the item after the first read (invalid)', async () => {
    const bench = await sweptBench(['stage:plan-review', 'stage:red']);
    const { tracker } = bench.deps;
    let reads = 0;
    const issue = (n: number) =>
      op<{ errors: TrackerError }>('moved')(async (ctx) => {
        reads += 1;
        const found = await ctx.use(tracker.issue(n));
        const moved = found.labels.filter((label) => label !== 'stage:plan-review');
        return reads <= 2 ? found : { ...found, labels: moved };
      });
    const end = await ended(bench, { ...bench.deps, tracker: { ...tracker, issue } });
    expect(end).toMatchObject({ kind: 'failed', cause: 'stale' });
    expect(stagesOf(bench)).toStrictEqual(['stage:plan-review', 'stage:red']);
  });

  it('[UWR-19] a resumed cleanup whose item cannot be read is not a success (exceptional)', async () => {
    const bench = await sweptBench(['stage:plan-review', 'stage:red']);
    const { tracker } = bench.deps;
    let reads = 0;
    const issue = (n: number) => {
      reads += 1;
      return reads === 1
        ? tracker.issue(n)
        : async () => Promise.resolve(err(failure(undefined, 'outage')));
    };
    const end = await ended(bench, { ...bench.deps, tracker: { ...tracker, issue } });
    expect(end).not.toMatchObject({ kind: 'done' });
    expect(stagesOf(bench)).toStrictEqual(['stage:plan-review', 'stage:red']);
  });

  it('[UWR-20] a move to a third stage after the swap ends stale with one swap and keeps that stage (invalid)', async () => {
    const bench = seedBench({ state: 'plan', labels: ['stage:plan'], effects: [SWAP] });
    const { tracker } = bench.deps;
    let swaps = 0;
    const swapLabel = (n: number, from: string, to: string) =>
      op<{ errors: TrackerError }>('moved-on')(async (ctx) => {
        swaps += 1;
        await ctx.use(tracker.swapLabel(n, from, to));
        await ctx.use(tracker.swapLabel(n, to, 'stage:red'));
      });
    const deps = {
      ...bench.deps,
      budgets: { ...bench.deps.budgets, stale: 3 },
      tracker: { ...tracker, swapLabel },
    };
    const written = await run(writeRetrying(jobOf(bench, deps, SWAP), 'swap'));
    expect(written).toMatchObject({ kind: 'ok', value: { kind: 'used-up', cls: 'stale' } });
    expect(swaps).toBe(1);
    expect(stagesOf(bench)).toStrictEqual(['stage:red']);
  });

  it('[UWR-21] the source stage gets the swap, and the target stage gets the cleanup only (valid)', async () => {
    for (const [labels, sent] of [
      [['stage:plan'], 1],
      [['stage:plan-review', 'stage:red'], 0],
    ] as const) {
      const bench = seedBench({ state: 'plan', labels: [...labels] });
      const written = await run(writeRetrying(jobOf(bench, bench.deps, SWAP), 'swap'));
      expect(written).toMatchObject({ kind: 'ok', value: { kind: 'ok' } });
      const calls = bench.tracker.calls.filter((call) => call.method === 'swapLabel');
      expect(calls).toHaveLength(sent);
      expect(stagesOf(bench)).toStrictEqual(['stage:plan-review']);
    }
  });
});
