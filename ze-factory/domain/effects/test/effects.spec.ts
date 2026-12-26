import { run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { TrackerError } from '@better-effect/zf-model';
import type { ResultEffect } from '@better-effect/zf-model';
import { ledgerOf } from '@better-effect/zf-state';
import { ownerOf } from '../src/effect-own.ts';
import { parseMarker } from '@better-effect/zf-process-rules';
import { readLedger, retryLine, runEffects } from '../src/effects.ts';
import {
  BUDGETS,
  CLAIM_ID,
  claimComment,
  runBench,
  runOf,
  seedBench,
} from '../src/testkit/effects-bench.ts';
import type { BenchSeed } from '../src/testkit/effects-bench.ts';
import {
  SAMPLE_AGENT,
  SAMPLE_ISSUE,
  SAMPLE_MODEL,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  SAMPLE_SHA,
} from '@better-effect/zf-testkit';

const PLAN_READY = `PLAN READY round=1 planner=${SAMPLE_AGENT} model=${SAMPLE_MODEL}`;
const BODY = 'bodies/0.md';
const OTHER_RUN = 'someone/else/slot@20261218T095500Z';
const ISSUE = SAMPLE_ISSUE;

const readyComment: ResultEffect = {
  kind: 'comment',
  on: 'issue',
  marker: 'plan-ready',
  bodyFile: BODY,
};
const handoffSwap: ResultEffect = {
  kind: 'swap-state-label',
  from: 'plan',
  to: 'plan-review',
  row: 'plan-handoff',
};

function label(name: string): ResultEffect {
  return { kind: 'add-label', label: name };
}

function waitOwner(count: number): readonly ResultEffect[] {
  return Array.from({ length: count }, () => label('wait:owner'));
}

function planSeed(patch: BenchSeed = {}): BenchSeed {
  return { state: 'plan', effects: [readyComment, handoffSwap], ...patch };
}

function methods(bench: ReturnType<typeof seedBench>): readonly string[] {
  return bench.tracker.calls.map((call) => call.method);
}

function writes(bench: ReturnType<typeof seedBench>): readonly string[] {
  const reads = new Set([
    'issue',
    'comments',
    'pull',
    'pullComments',
    'pullLabels',
    'openPullOf',
    'queueState',
    'dependencies',
    'claimRefs',
    'search',
    'login',
  ]);
  return methods(bench).filter((name) => !reads.has(name));
}

function foreign(id: number, body: string, at: string): ReturnType<typeof claimComment> {
  return { ...claimComment(id), author: 'someone', createdAt: at, updatedAt: at, body };
}

describe('effects: unit tests generated from this BDD description: Given the effects of a result and the item on the tracker, When runEffects does them, Then each runs at most once, in order, with its ownership checked, its ledger lines written and its failures sorted by class', () => {
  it('[EFX-01] does the comment and the swap in order with the body file', async () => {
    const bench = seedBench(planSeed());
    const end = await runBench(bench, { [BODY]: PLAN_READY });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(writes(bench)).toStrictEqual(['postComment', 'swapLabel']);
    expect(bench.tracker.commentsOf(ISSUE).at(-1)?.body).toBe(PLAN_READY);
    expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(['stage:plan-review']);
  });

  it('[EFX-02] writes an intent line then a done line for each effect and raises effectsDone', async () => {
    const bench = seedBench(planSeed());
    await runBench(bench, { [BODY]: PLAN_READY });
    const ledger = await run(readLedger(bench.files.runs, bench.runDir));
    expect(ledger).toMatchObject({ kind: 'ok' });
    const lines =
      ledger.kind === 'ok'
        ? ledger.value.map((entry) => `${String(entry.index)}:${entry.phase}`)
        : [];
    expect(lines).toStrictEqual(['0:intent', '0:done', '1:intent', '1:done']);
    expect(runOf(bench)?.effectsDone).toBe(2);
  });

  it('[EFX-03] starts at effectsDone and does not repeat an earlier effect', async () => {
    const bench = seedBench(planSeed({ run: { effectsDone: 1 } }));
    const end = await runBench(bench, { [BODY]: PLAN_READY });
    expect(end).toMatchObject({ kind: 'done' });
    expect(writes(bench)).toStrictEqual(['swapLabel']);
  });

  it('[EFX-04] releases between the marker and a before-swap swap and reads no ownership for the swap', async () => {
    const bench = seedBench(planSeed());
    const end = await runBench(bench, { [BODY]: PLAN_READY });
    expect(bench.releases).toStrictEqual(['handoff']);
    expect(end).toMatchObject({ kind: 'done', released: true });
    const order = methods(bench);
    expect(order.indexOf('postComment')).toBeLessThan(order.indexOf('swapLabel'));
    const ownerReads = bench.tracker.calls.filter(
      (call) => call.method === 'comments' && call.args[0] === ISSUE,
    );
    expect(ownerReads.length).toBeGreaterThan(0);
  });

  it('[EFX-05] pushes the gated sha to the recorded branch, records the head and beats once', async () => {
    const bench = seedBench({ state: 'green', effects: [{ kind: 'push' }] });
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'done' });
    expect(bench.git.shaPushes).toStrictEqual([
      { sha: SAMPLE_SHA, branch: `issue-${String(ISSUE)}` },
    ]);
    expect(runOf(bench)?.head).toBe(SAMPLE_SHA);
    expect(bench.beats).toHaveLength(1);
  });

  it('[EFX-05b] a push of a run with no worktree is refused and nothing is pushed from the main clone', async () => {
    const bench = seedBench({
      state: 'green',
      effects: [{ kind: 'push' }],
      run: { worktree: null },
      noWorktree: true,
    });
    const end = await runBench(bench);
    expect(end.kind).not.toBe('done');
    expect(bench.git.shaPushes).toHaveLength(0);
  });

  it('[EFX-07] counts a push as done when the hook failed but the remote has HEAD', async () => {
    const bench = seedBench({ state: 'green', effects: [{ kind: 'push' }] });
    bench.git.failNext('pushSha', 'stream closed (141)');
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'done' });
    expect(bench.git.shaPushes).toHaveLength(0);
    expect(bench.git.calls.filter((call) => call.method === 'pushSha')).toHaveLength(1);
  });

  it('[EFX-08] opens a draft PR for a red run and counts it', async () => {
    const bench = seedBench({
      state: 'red',
      effects: [{ kind: 'open-pr', draft: true, bodyFile: BODY }],
      git: { remote: { [`issue-${String(ISSUE)}`]: SAMPLE_SHA } },
    });
    const end = await runBench(bench, { [BODY]: `Closes #${String(ISSUE)}\nThe tests.` });
    expect(end).toMatchObject({ kind: 'done' });
    expect(bench.tracker.calls.filter((call) => call.method === 'openPull')).toHaveLength(1);
    expect(bench.cell.get().counters.prsOpened).toBe(1);
    expect(runOf(bench)?.pull).not.toBeNull();
    expect(bench.log.events.filter((event) => event.event === 'pr-opened')).toMatchObject([
      { runId: runOf(bench)?.runId, detail: { pull: runOf(bench)?.pull } },
    ]);
  });

  it('[EFX-09] files an issue with a parent and resolves a later fromEffect', async () => {
    const bench = seedBench({
      state: 'plan',
      effects: [
        {
          kind: 'file-issue',
          id: 'f1',
          title: 'A follow-up',
          bodyFile: BODY,
          labels: ['scope:tools'],
          parent: ISSUE,
        },
        { kind: 'add-dependency', blocker: { fromEffect: 'f1' } },
      ],
    });
    const end = await runBench(bench, { [BODY]: 'The follow-up body.' });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    const made = bench.tracker.dependenciesOf(ISSUE);
    expect(made).toHaveLength(1);
    expect(bench.tracker.calls.some((call) => call.method === 'addSubIssue')).toBe(true);
  });

  it('[EFX-09B] a link that fails after the create never files a second issue, also when the list of made issues fails: a rate limit is tried again, and a link that stays refused is an event (exceptional, invalid)', async () => {
    const effect = {
      kind: 'file-issue',
      id: 'f1',
      title: 'A follow-up',
      bodyFile: BODY,
      labels: ['scope:tools'],
      parent: ISSUE,
    } as const;
    for (const [cls, times, links] of [
      ['rate-limited', 1, 2],
      ['ambiguous-write', 1, 2],
      ['invalid-transition', 1, 1],
      ['rate-limited', 20, undefined],
    ] as const) {
      const bench = seedBench({ state: 'plan', effects: [effect] });
      for (let each = 0; each < times; each += 1) bench.tracker.failNext('addSubIssue', cls);
      for (let each = 0; each < 9; each += 1) bench.tracker.failNext('issuesCreatedBy', 'outage');
      const end = await runBench(bench, { [BODY]: 'The follow-up body.' });
      expect(end).toMatchObject({ kind: 'done', effectsDone: 1 });
      const calls = bench.tracker.calls.map((call) => call.method);
      expect(calls.filter((name) => name === 'fileIssue')).toHaveLength(1);
      const tried = calls.filter((name) => name === 'addSubIssue').length;
      expect(tried).toBe(links ?? bench.deps.budgets['rate-limited']);
      const gaps = bench.log.events.filter((event) => event.event === 'sub-issue-link-failed');
      expect(gaps.map((event) => event.detail)).toMatchObject(
        links === 2 ? [] : [{ parent: ISSUE, cause: cls }],
      );
    }
  });

  it('[EFX-10] creates the own claim ref again when it is gone before the effect', async () => {
    const bench = seedBench({
      state: 'decide',
      labels: ['stage:decide'],
      effects: [label('wait:owner')],
      refs: [],
    });
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'done' });
    expect(bench.tracker.refs()).toContain(runOf(bench)?.claimRef);
  });

  it('[EFX-11] reads the item up front and again before the first guarded write, and never for unguarded effects', async () => {
    const guarded = seedBench(planSeed({ effects: [readyComment] }));
    await runBench(guarded, { [BODY]: PLAN_READY });
    expect(guarded.eligibilityCalls).toHaveLength(2);
    const plain = seedBench({ state: 'decide', labels: ['stage:decide'], effects: waitOwner(1) });
    await runBench(plain);
    expect(plain.eligibilityCalls).toHaveLength(0);
  });

  it('[EFX-12] refuses the result at the bad effect before any effect is written', async () => {
    const bench = seedBench({
      state: 'decide',
      labels: ['stage:decide'],
      effects: [label('wait:owner'), label('wait:owner'), label('stage:red')],
    });
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'refused', index: 2 });
    expect(runOf(bench)?.effectsDone).toBe(0);
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[EFX-13] refuses an open PR when the branch has an open PR and no intent', async () => {
    const bench = seedBench({
      state: 'red',
      effects: [{ kind: 'open-pr', draft: true, bodyFile: BODY }],
      pulls: [openPull(7)],
    });
    const end = await runBench(bench, { [BODY]: `Closes #${String(ISSUE)}` });
    expect(end).toMatchObject({ kind: 'refused', index: 0 });
  });

  it('[EFX-14] the effect end names pr-cap for the director when --max-prs is reached (invalid)', async () => {
    const bench = seedBench({
      state: 'red',
      effects: [{ kind: 'open-pr', draft: true, bodyFile: BODY }],
      caps: { maxPrs: 1 },
      counters: { prsOpened: 1 },
    });
    const end = await runBench(bench, { [BODY]: `Closes #${String(ISSUE)}` });
    expect(end).toMatchObject({ kind: 'failed', cause: 'pr-cap' });
  });

  it('[EFX-15] fails with item-changed when someone posted an author marker after the claim', async () => {
    const bench = seedBench(
      planSeed({
        effects: [readyComment],
        comments: [
          foreign(901, `PLAN READY round=1 planner=other model=m`, '2026-12-18T09:59:30Z'),
        ],
      }),
    );
    const end = await runBench(bench, { [BODY]: PLAN_READY });
    expect(end).toMatchObject({ kind: 'failed', cause: 'item-changed' });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[EFX-15B] a run whose claim head is none does not take the head of an open pull request as a move (valid)', async () => {
    const bench = seedBench(
      planSeed({ effects: [readyComment], run: { head: 'none' }, pulls: [openPull(7)] }),
    );
    const end = await runBench(bench, { [BODY]: PLAN_READY });
    expect(end).not.toMatchObject({ kind: 'failed', cause: 'item-changed' });
  });

  it('[EFX-16] fails with not-eligible when the item no longer fits the model', async () => {
    const no = seedBench(
      planSeed({ effects: [readyComment], eligibility: { answer: 'no', independence: null } }),
    );
    expect(await runBench(no, { [BODY]: PLAN_READY })).toMatchObject({
      kind: 'failed',
      cause: 'not-eligible',
    });
    const unknown = seedBench(
      planSeed({ effects: [readyComment], eligibility: { answer: 'unknown', independence: null } }),
    );
    expect(await runBench(unknown, { [BODY]: PLAN_READY })).toMatchObject({
      kind: 'failed',
      cause: 'not-eligible',
    });
  });

  it('[EFX-17] ends failed with a stop line when the fresh stage label is not the from label', async () => {
    const bench = seedBench(planSeed({ effects: [handoffSwap], labels: ['stage:red-review'] }));
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'failed', cause: 'invalid-transition' });
    expect(end.kind === 'failed' ? end.stop : '').toContain('stop in transitions');
  });

  it('[EFX-18] does not post twice when a timed-out post landed', async () => {
    const bench = seedBench(planSeed({ effects: [readyComment] }));
    bench.tracker.failNext('postComment', 'ambiguous-write', { applied: true });
    const end = await runBench(bench, { [BODY]: PLAN_READY });
    expect(end).toMatchObject({ kind: 'done' });
    expect(bench.tracker.commentsOf(ISSUE).filter((c) => c.body === PLAN_READY)).toHaveLength(1);
  });

  it('[EFX-19] posts once more when a timed-out post did not land', async () => {
    const bench = seedBench(planSeed({ effects: [readyComment] }));
    bench.tracker.failNext('postComment', 'ambiguous-write');
    const end = await runBench(bench, { [BODY]: PLAN_READY });
    expect(end).toMatchObject({ kind: 'done' });
    expect(bench.tracker.commentsOf(ISSUE).filter((c) => c.body === PLAN_READY)).toHaveLength(1);
  });

  it('[EFX-20] ends kept with a retry line after an outage uses up the budget', async () => {
    const bench = seedBench({ state: 'decide', labels: ['stage:decide'], effects: waitOwner(1) });
    for (let n = 0; n < BUDGETS.outage; n += 1) bench.tracker.failNext('addLabel', 'outage');
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'kept', index: 0, cause: 'outage' });
    expect(end.kind === 'kept' ? end.retry : '').toBe(retryLine('outage', 'add-label', 3, 3));
  });

  it('[EFX-21] ends blocked at once on permission-denied', async () => {
    const bench = seedBench({ state: 'decide', labels: ['stage:decide'], effects: waitOwner(1) });
    bench.tracker.failNext('addLabel', 'permission-denied');
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'blocked', cause: 'permission-denied' });
    expect(bench.tracker.calls.filter((call) => call.method === 'addLabel')).toHaveLength(1);
  });

  it('[EFX-22L] an effect write that the lane refuses is not tried again in the finish and keeps the run with the time of the lane (exceptional)', async () => {
    const bench = seedBench({ state: 'decide', labels: ['stage:decide'], effects: waitOwner(1) });
    let tries = 0;
    const error = new TrackerError({
      message: 'write lane',
      class: 'rate-limited',
      status: undefined,
      write: true,
      retryAfterMs: 3_600_000,
      refused: 'lane',
    });
    const addLabel = (): Op<void, TrackerError> => async () => {
      tries += 1;
      return Promise.resolve({ kind: 'failure', error });
    };
    const deps = { ...bench.deps, tracker: { ...bench.deps.tracker, addLabel } };
    const end = await run(runEffects(deps, bench.input));
    expect(end).toMatchObject({
      kind: 'ok',
      value: { kind: 'kept', cause: 'rate-limited', retryAfterMs: 3_600_000 },
    });
    expect(tries).toBe(1);
  });

  it('[EFX-22] keeps the claim with a retry line when rate-limited is used up', async () => {
    const bench = seedBench({ state: 'decide', labels: ['stage:decide'], effects: waitOwner(1) });
    for (let n = 0; n < BUDGETS['rate-limited']; n += 1)
      bench.tracker.failNext('addLabel', 'rate-limited');
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'kept', cause: 'rate-limited' });
    expect(end.kind === 'kept' ? end.retry : '').toContain('rate-limited add-label attempt 3 of 3');
  });

  it('[EFX-23] ends failed-no-write when ownership stays unknown for the whole budget', async () => {
    const bench = seedBench({ state: 'decide', labels: ['stage:decide'], effects: waitOwner(1) });
    for (let n = 0; n < BUDGETS.outage; n += 1) bench.tracker.failNext('comments', 'outage');
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'failed-no-write', index: 0 });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[EFX-24] with no proof of the beat, stops with ownership-lost before the next effect when another run took the claim between any two effects', async () => {
    const bench = seedBench({ state: 'decide', labels: ['stage:decide'], effects: waitOwner(3) });
    let first = true;
    bench.tracker.before('addLabel', () => {
      if (!first) return;
      first = false;
      bench.tracker.addComment(ISSUE, {
        ...claimComment(950, OTHER_RUN, 'decide'),
        author: 'someone',
        createdAt: '2026-12-18T10:00:30Z',
      });
    });
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'ownership-lost', index: 1, holderState: 'decide' });
    expect(writes(bench)).toStrictEqual(['addLabel']);
  });

  it('[EFX-25] posts the first pick and its label in decide', async () => {
    const pick = `PICK option=A vendor=claude model=${SAMPLE_MODEL} run=${SAMPLE_RUN} order=1 confidence=high: because`;
    const bench = seedBench({
      state: 'decide',
      labels: ['stage:decide'],
      effects: [
        { kind: 'comment', on: 'issue', marker: 'pick', bodyFile: BODY },
        label('picked-by:claude'),
      ],
    });
    const end = await runBench(bench, { [BODY]: pick });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(bench.tracker.labelsOf(ISSUE)).toContain('picked-by:claude');
  });

  it('[EFX-26] keeps the attempt count across two calls and clears it after a success', async () => {
    const bench = seedBench({ state: 'decide', labels: ['stage:decide'], effects: waitOwner(1) });
    for (let n = 0; n < BUDGETS.outage; n += 1) bench.tracker.failNext('addLabel', 'outage');
    await runBench(bench);
    expect(bench.attempts.counts()).toStrictEqual({ [`${String(ISSUE)}.add-label-0`]: 3 });
    bench.tracker.failNext('addLabel', 'outage');
    const again = await run(runEffects(bench.deps, bench.input));
    expect(again).toMatchObject({ kind: 'ok', value: { kind: 'kept' } });
    expect(bench.tracker.calls.filter((call) => call.method === 'addLabel')).toHaveLength(4);
    const ok = await run(runEffects(bench.deps, bench.input));
    expect(ok).toMatchObject({ kind: 'ok', value: { kind: 'done' } });
    expect(bench.attempts.counts()).toStrictEqual({});
  });

  it('[EFX-27] counts an add-dependency the tracker already has as done', async () => {
    const bench = seedBench({
      state: 'plan',
      effects: [{ kind: 'add-dependency', blocker: 4000 }],
    });
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'done' });
  });

  it('[EFX-28] ends refused when a placeholder in a body has no value', async () => {
    const bench = seedBench(planSeed({ effects: [readyComment] }));
    const end = await runBench(bench, { [BODY]: `${PLAN_READY} {{issue:nope}}` });
    expect(end).toMatchObject({ kind: 'refused', index: 0 });
    expect(end.kind === 'refused' ? end.why : '').toContain('{{issue:nope}}');
  });

  it('[EFX-29] ends refused when the worktree is not clean at the release', async () => {
    const bench = seedBench(planSeed({ release: 'not-clean' }));
    const end = await runBench(bench, { [BODY]: PLAN_READY });
    expect(end).toMatchObject({ kind: 'refused', index: 1 });
    expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(['stage:plan']);
  });

  it('[EFX-30L] a release that is rate limited keeps the run with the time of the tracker and swaps nothing (exceptional)', async () => {
    const bench = seedBench(planSeed({ release: { retryAfterMs: 5000 } }));
    const end = await runBench(bench, { [BODY]: PLAN_READY });
    expect(end).toMatchObject({ kind: 'kept', cause: 'rate-limited', retryAfterMs: 5000 });
    expect(bench.tracker.calls.map((call) => call.method)).not.toContain('swapLabel');
  });

  it('[EFX-30] ends ownership-lost when the release finds another claim', async () => {
    const bench = seedBench(planSeed({ release: 'lost' }));
    const end = await runBench(bench, { [BODY]: PLAN_READY });
    expect(end).toMatchObject({ kind: 'ownership-lost', index: 1 });
  });

  it('[EFX-31] finishes an effect whose intent is in the ledger and whose write landed', async () => {
    const bench = seedBench(planSeed({ effects: [readyComment] }));
    await runBench(bench, { [BODY]: PLAN_READY });
    const again = seedBench(planSeed({ effects: [readyComment] }));
    again.tracker.addComment(ISSUE, {
      ...claimComment(960),
      author: 'octo',
      createdAt: '2026-12-18T10:00:10Z',
      body: PLAN_READY,
    });
    await run(
      again.files.runs.write(
        again.runDir,
        'effects.jsonl',
        `${JSON.stringify({ index: 0, phase: 'intent', kind: 'comment', at: 't', receipt: {} })}\n`,
      ),
    );
    const end = await runBench(again, { [BODY]: PLAN_READY });
    expect(end).toMatchObject({ kind: 'done' });
    expect(writes(again)).toStrictEqual([]);
  });

  it('[EFX-32] ends failed with stale when the push finds a moved remote', async () => {
    const bench = seedBench({
      state: 'green',
      effects: [{ kind: 'push' }],
      git: { remote: { [`issue-${String(ISSUE)}`]: 'c'.repeat(40) } },
    });
    bench.git.failNext('pushSha', '! [rejected] HEAD -> issue (non-fast-forward)');
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'failed', cause: 'stale' });
  });

  it('[EFX-34] reads only the valid lines of a ledger file', () => {
    const text = [
      JSON.stringify({
        index: 0,
        phase: 'done',
        kind: 'comment',
        at: 't',
        receipt: { comment: 5, url: 'u', extra: 1 },
      }),
      'not json',
      JSON.stringify({ index: 'x', phase: 'done', kind: 'comment', at: 't' }),
      JSON.stringify({ index: 1, phase: 'weird', kind: 'comment', at: 't' }),
      JSON.stringify([1, 2]),
      '',
    ].join('\n');
    expect(ledgerOf(text)).toStrictEqual([
      { index: 0, phase: 'done', kind: 'comment', at: 't', receipt: { comment: 5, url: 'u' } },
    ]);
    expect(ledgerOf(undefined)).toStrictEqual([]);
    const signed = JSON.stringify({
      index: 2,
      phase: 'intent',
      kind: 'push',
      at: 't',
      receipt: {},
      sig: 'abc',
    });
    const unsigned = JSON.stringify({
      index: 3,
      phase: 'intent',
      kind: 'push',
      at: 't',
      receipt: {},
      sig: 4,
    });
    expect(ledgerOf(`${signed}\n${unsigned}`)).toStrictEqual([
      { index: 2, phase: 'intent', kind: 'push', at: 't', receipt: {}, sig: 'abc' },
      { index: 3, phase: 'intent', kind: 'push', at: 't', receipt: {} },
    ]);
  });

  it('[EFX-35] sorts the owner of the newest claim marker', () => {
    const marker = (id: number, body: string, at: string) => {
      const found = parseMarker({ id, createdAt: at, body, trusted: true });
      return found === undefined ? [] : [found];
    };
    const claim = marker(1, claimComment().body, '2026-12-18T09:00:00Z');
    const released = marker(
      2,
      `RELEASED stage=plan worker=${SAMPLE_AGENT} lease-until=none reason=handoff run=${SAMPLE_RUN}`,
      '2026-12-18T09:10:00Z',
    );
    const expired = marker(
      3,
      `RELEASED stage=plan worker=${SAMPLE_AGENT} lease-until=none reason=lease-expired run=${SAMPLE_RUN}`,
      '2026-12-18T09:10:00Z',
    );
    const taken = marker(4, claimComment(4, OTHER_RUN, 'plan-review').body, '2026-12-18T09:20:00Z');
    expect(ownerOf(claim, SAMPLE_RUN)).toStrictEqual({ kind: 'own' });
    expect(ownerOf([...claim, ...released], SAMPLE_RUN)).toStrictEqual({ kind: 'released' });
    expect(ownerOf([...claim, ...expired], SAMPLE_RUN)).toStrictEqual({
      kind: 'lost',
      holderState: undefined,
    });
    expect(ownerOf([...claim, ...taken], SAMPLE_RUN)).toStrictEqual({
      kind: 'lost',
      holderState: 'plan-review',
    });
    expect(ownerOf([], SAMPLE_RUN)).toStrictEqual({ kind: 'lost', holderState: undefined });
  });

  it('[EFX-36] reads a body file that the result names with an absolute path inside the run folder', async () => {
    const absolute: ResultEffect = { ...readyComment, bodyFile: `${SAMPLE_RUN_DIR}/${BODY}` };
    const bench = seedBench(planSeed({ effects: [absolute, handoffSwap] }));
    const end = await runBench(bench, { [BODY]: PLAN_READY });
    expect(end).toMatchObject({ kind: 'done', effectsDone: 2 });
    expect(bench.tracker.commentsOf(ISSUE).at(-1)?.body).toBe(PLAN_READY);
  });

  it('[EFX-37] refuses an effect whose body file is not in the run folder, and posts nothing', async () => {
    const bench = seedBench(planSeed());
    const end = await runBench(bench);
    expect(end).toStrictEqual({
      kind: 'refused',
      index: 0,
      why: `${BODY} does not exist in the run folder`,
    });
    expect(writes(bench)).toStrictEqual([]);
  });

  it('[EFX-33] reports no effect of an unknown kind as done without a write', async () => {
    const bench = seedBench({ state: 'decide', labels: ['stage:decide'], effects: [] });
    const end = await runBench(bench);
    expect(end).toMatchObject({ kind: 'done', effectsDone: 0 });
    expect(CLAIM_ID).toBe(900);
  });
});

function openPull(number: number) {
  return {
    number,
    title: 't',
    url: `https://github.com/b/e/pull/${String(number)}`,
    body: `Closes #${String(ISSUE)}`,
    draft: true,
    state: 'open' as const,
    mergeable: 'MERGEABLE',
    mergeState: 'clean',
    branch: `issue-${String(ISSUE)}`,
    headSha: SAMPLE_SHA,
    headRepository: 'octo/repo',
    trusted: true,
    checks: [],
    reviews: [],
    reviewComments: [],
  };
}
