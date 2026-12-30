import { panic } from '@better-effect/kernel';
import { SAMPLE_RECORD } from '@better-effect/zf-process-rules/testkit';
import { describe, expect, it } from '@rstest/core';
import {
  CAP_DRAIN_CAUSE,
  ITEM_FAILURE_WINDOW_MS,
  STOP_CAUSE,
  gapUsage,
  isoOf,
  skipWhyOf,
} from '@better-effect/zf-model';
import type {
  Cooldown,
  DirectorState,
  ResultEffect,
  ResultOutcome,
  Outcome,
} from '@better-effect/zf-model';
import type { AfterEnd } from '../src/finish-state.ts';
import { afterRun, RELEASE_OF, traceBody, WORKTREE_OF } from '../src/finish.ts';
import { claimComment } from '@better-effect/zf-effects/testkit';
import {
  finishBench,
  GREEN_HANDOFF,
  GREEN_READY_BODIES,
  prepareFiles,
  runFinish,
  WORKTREE,
} from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import {
  SAMPLE_AGENT,
  SAMPLE_ISSUE,
  SAMPLE_MAIN_CLONE,
  SAMPLE_MODEL,
  SAMPLE_PRICE_DATE,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  SAMPLE_TIME,
  sampleRun,
  sampleUsage,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';

const ISSUE = SAMPLE_ISSUE;
const BODY = 'bodies/0.md';
const OWN_MARK = { [WORKTREE]: SAMPLE_RUN };
const SCRATCH = `${SAMPLE_MAIN_CLONE}/.worktrees/scratch/${SAMPLE_RUN.replaceAll('/', '-')}`;
const PUSHED = { [`${WORKTREE} origin/issue-${String(ISSUE)}..HEAD`]: 0 };
const PLAN_READY = `PLAN READY round=1 planner=${SAMPLE_AGENT} model=${SAMPLE_MODEL}`;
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

function handoffSeed(patch: FinishSeed = {}): FinishSeed {
  return {
    state: 'plan',
    effects: [readyComment, handoffSwap],
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    ...patch,
  };
}

function completedSeed(patch: FinishSeed = {}): FinishSeed {
  return {
    state: 'plan',
    effects: [],
    result: { outcome: 'completed', releaseReason: 'done' },
    ...patch,
  };
}

async function started(
  seed: FinishSeed,
  texts: Readonly<Record<string, string>> = {},
): Promise<FinishBench> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, texts);
  return bench;
}

function bodies(bench: FinishBench): readonly string[] {
  return bench.tracker.commentsOf(ISSUE).map((comment) => comment.body);
}

function firstWords(bench: FinishBench): readonly string[] {
  return bodies(bench).map((body) => body.split(' ')[0] ?? '');
}

function count(bench: FinishBench, word: string): number {
  return firstWords(bench).filter((first) => first === word).length;
}

function slotOf(bench: FinishBench) {
  return bench.cell.get().slots[0];
}

async function seedCooldowns(
  bench: FinishBench,
  cooldowns: DirectorState['cooldowns'],
): Promise<void> {
  await bench.cell.update((state) => ({ ...state, cooldowns }))({});
}

const SLOT = 'mbp-worker-1';
const END_WINDOWS = Object.freeze({ runnerWindowMs: 1_800_000, environmentWindowMs: 1_800_000 });
const WINDOW = Object.freeze({ now: 2, ms: ITEM_FAILURE_WINDOW_MS });
const PICKABLE = isoOf(1 + ITEM_FAILURE_WINDOW_MS);
const MODEL_TWICE = `failed 2 runs in 24 hours, pickable again at ${PICKABLE}`;

function withRun(state: DirectorState): DirectorState {
  return {
    ...state,
    slots: state.slots.map((slot) => ({ ...slot, run: sampleRun({ issue: ISSUE }) })),
  };
}

const HOUR = 3_600_000;

function onlyCooldown(state: DirectorState): Cooldown {
  const found = state.cooldowns[0];
  return found ?? panic(new Error('the state has no cooldown'));
}

function runAt(state: DirectorState, patch: Partial<AfterEnd>, now: number): DirectorState {
  const end: AfterEnd = {
    outcome: 'failed',
    released: 'stopped',
    made: false,
    cause: 'gate-failed: preflight',
    kept: false,
    moved: false,
    stage: 'red',
    ...patch,
  };
  return afterRun(
    withRun(state),
    SLOT,
    end,
    now,
    1_800_000,
    1,
    ITEM_FAILURE_WINDOW_MS,
    END_WINDOWS,
  );
}

function ranState(): DirectorState {
  return withRun(sampleState({ slots: [sampleSlot()] }));
}

function failedWith(state: DirectorState, cause: string): DirectorState {
  return withRun(
    afterRun(
      state,
      SLOT,
      {
        outcome: 'failed',
        released: 'stopped',
        made: false,
        cause,
        kept: false,
        moved: false,
        stage: 'red',
      },
      1,
      1,
      1,
      ITEM_FAILURE_WINDOW_MS,
      END_WINDOWS,
    ),
  );
}

function failedAll(causes: readonly string[]): DirectorState {
  let state = ranState();
  for (const cause of causes) state = failedWith(state, cause);
  return state;
}

function mutating(bench: FinishBench): readonly string[] {
  const reads = new Set([
    'issue',
    'comments',
    'pull',
    'pullComments',
    'openPullOf',
    'queueState',
    'dependencies',
    'claimRefs',
    'search',
    'login',
  ]);
  return bench.tracker.calls.map((call) => call.method).filter((name) => !reads.has(name));
}

describe('finish: unit tests generated from this BDD description: Given a run whose agent wrote its result, When finishRun ends the run, Then the result is checked, the gates and effects run, the claim is released, the worktree is removed, one trace is posted and the slot is freed, each part once also after a crash', () => {
  it('[FIN-01] hands off: marker, release, swap, worktree removed, one trace, slot free', async () => {
    const bench = await started(handoffSeed(), { [BODY]: PLAN_READY });
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', runDir: SAMPLE_RUN_DIR });
    expect(firstWords(bench)).toStrictEqual(['CLAIM', 'PLAN', 'RELEASED', 'TRACE']);
    const order = mutating(bench);
    expect(order.indexOf('deleteRef')).toBeLessThan(order.indexOf('swapLabel'));
    expect(bodies(bench)[2]).toContain('reason=handoff');
    expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(['stage:plan-review']);
    expect(bench.git.calls.some((call) => call.method === 'removeWorktree')).toBe(true);
    expect(slotOf(bench)).toMatchObject({ phase: 'free', run: null });
  });

  it('[FIN-02] completes with no effect: gates are not run, release after the effects', async () => {
    const bench = await started(completedSeed());
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished' });
    expect(bodies(bench)[1]).toContain('reason=done');
    expect(bench.exec.calls.some((call) => call.args.includes('preflight'))).toBe(false);
    expect(bench.queued).toStrictEqual([]);
  });

  it('[FIN-03] a green push with a failing gate answers a follow-up and counts the round', async () => {
    const stdout =
      'build-lint  1.0s  FAIL\naffected  1.0s  ok\nrepository  1.0s  ok\nno-stubs  1.0s  ok';
    const seed: FinishSeed = {
      state: 'green',
      effects: GREEN_HANDOFF,
      result: { outcome: 'handed-off', releaseReason: 'handoff' },
      rules: [
        { match: ['pnpm', 'preflight'], output: { stdout } },
        { match: ['git', 'rev-list'] },
        { match: ['node', 'clean-room'], output: { stdout: 'clean-room: 0 shared lines' } },
        { match: ['pnpm', 'nx'] },
      ],
    };
    const bench = await started(seed, GREEN_READY_BODIES);
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps).toHaveLength(1);
    expect(slotOf(bench)?.run?.gateRounds).toBe(1);
    expect(slotOf(bench)?.phase).toBe('running');
    expect(bench.git.shaPushes).toHaveLength(0);
  });

  it('[FIN-03B] the heavy commands of the gates of a push, the clean room included, go through the heavy queue as gate jobs of the slot and the issue, and the cheap gates run before any of them (valid)', async () => {
    const seed: FinishSeed = {
      state: 'green',
      effects: GREEN_HANDOFF,
      result: { outcome: 'handed-off', releaseReason: 'handoff' },
      rules: [
        { match: ['git', 'rev-list'] },
        { match: ['node', 'clean-room'], output: { stdout: 'clean-room: 0 shared lines' } },
      ],
    };
    const bench = await started(seed, GREEN_READY_BODIES);
    await runFinish(bench);
    expect(bench.queued[0]?.sequence).toBeDefined();
    expect(bench.queued[0]?.sequence).toBe(bench.queued[1]?.sequence);
    expect(bench.queued).toMatchObject([
      {
        kind: 'gate',
        slot: bench.input.slot,
        issue: ISSUE,
        label: 'gate-1-clean-room.log',
        gate: 'clean-room',
      },
      {
        kind: 'gate',
        slot: bench.input.slot,
        issue: ISSUE,
        label: 'gate-1-vocabulary.log',
        gate: 'vocabulary',
      },
    ]);
  });

  it('[FIN-04] a paused run keeps the claim, beats once, keeps the worktree and continues', async () => {
    const bench = await started(
      completedSeed({
        noReleaseReason: true,
        result: { outcome: 'paused', step: 'check-the-coverage' },
      }),
    );
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'continued' });
    expect(count(bench, 'RELEASED')).toBe(0);
    expect(bodies(bench).at(-1)).toContain('outcome=paused');
    expect(bench.beatLog).toContain('beat');
    expect(bench.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
    expect(slotOf(bench)?.run?.pausedRounds).toBe(1);
  });

  it('[FIN-05] the first decide result does its effects then asks for input', async () => {
    const pick = `PICK option=A vendor=claude model=${SAMPLE_MODEL} run=${SAMPLE_RUN} order=1 confidence=high: because`;
    const seed: FinishSeed = {
      state: 'decide',
      labels: ['stage:decide'],
      effects: [
        { kind: 'comment', on: 'issue', marker: 'pick', bodyFile: BODY },
        { kind: 'add-label', label: 'picked-by:claude' },
      ],
      noReleaseReason: true,
      result: { outcome: 'needs-input', requests: [{ kind: 'issue', number: 7 }] },
    };
    const bench = await started(seed, { [BODY]: pick });
    const end = await runFinish(bench);
    expect(end).toStrictEqual({
      kind: 'needs-input',
      requests: [{ kind: 'issue', number: 7 }],
      pickPosted: true,
    });
    expect(bench.tracker.labelsOf(ISSUE)).toContain('picked-by:claude');
    expect(count(bench, 'RELEASED')).toBe(0);
    expect(slotOf(bench)?.phase).toBe('running');
  });

  it('[FIN-06] a made result ends blocked with the route line, zero usage and a cooldown', async () => {
    const seed: FinishSeed = {
      state: 'decide',
      labels: ['stage:decide'],
      usage: sampleUsage(55, 9),
    };
    const bench = await started(seed);
    const end = await runFinish(bench, {
      from: 'made',
      made: {
        outcome: 'blocked',
        releaseReason: 'blocked',
        effects: [{ kind: 'add-label', label: 'wait:owner' }],
        routeLine: 'blocked by a dependency',
        read: ['ai-sdlc/routes/x.md'],
      },
    });
    expect(end).toMatchObject({ kind: 'finished' });
    const trace = bodies(bench).at(-1) ?? '';
    expect(trace).toContain('tokens=0 tokens-in=0 tokens-cached=0 tokens-out=0 cost=0.0000');
    expect(trace).toContain('route: blocked by a dependency');
    expect(trace).toContain('read: routes/x.md');
    expect(bench.tracker.labelsOf(ISSUE)).toContain('wait:owner');
    expect(bench.cell.get().cooldowns).toHaveLength(1);
  });

  it('[FIN-07] a release request for a stop posts RELEASED stopped and keeps the worktree', async () => {
    const bench = await started(completedSeed());
    const end = await runFinish(bench, {
      from: 'release',
      outcome: 'stopped',
      cause: 'stopped-by-a-person',
      keepWorktree: true,
    });
    expect(end).toMatchObject({ kind: 'finished' });
    expect(bodies(bench)[1]).toContain('reason=stopped');
    expect(bodies(bench).at(-1)).toContain(`worktree kept: ${WORKTREE}`);
    expect(bench.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
    expect(bench.git.calls.some((call) => call.method === 'pushSha')).toBe(false);
  });

  it('[FIN-08] a paused result under a drain ends as stopped and does not continue', async () => {
    const bench = await started(
      completedSeed({ noReleaseReason: true, result: { outcome: 'paused' } }),
    );
    const end = await runFinish(bench, { stopping: 'drain' });
    expect(end).toMatchObject({ kind: 'finished' });
    expect(bodies(bench)[1]).toContain('reason=stopped');
    expect(bodies(bench).at(-1)).toContain('outcome=stopped');
  });

  it('[FIN-09] each outcome gives its release reason and worktree rule', async () => {
    const cases: readonly {
      readonly request: Partial<Parameters<typeof runFinish>[1]>;
      readonly reason: string | undefined;
      readonly removed: boolean;
    }[] = [
      { request: { from: 'release', outcome: 'failed' }, reason: 'stopped', removed: true },
      { request: { from: 'release', outcome: 'ownership-lost' }, reason: undefined, removed: true },
      {
        request: {
          from: 'made',
          made: {
            outcome: 'completed',
            releaseReason: 'done',
            effects: [],
            routeLine: 'r',
            read: [],
          },
        },
        reason: 'done',
        removed: true,
      },
      {
        request: {
          from: 'made',
          made: {
            outcome: 'handed-off',
            releaseReason: 'handoff',
            effects: [],
            routeLine: 'r',
            read: [],
          },
        },
        reason: 'handoff',
        removed: true,
      },
      {
        request: {
          from: 'made',
          made: {
            outcome: 'blocked',
            releaseReason: 'blocked',
            effects: [],
            routeLine: 'r',
            read: [],
          },
        },
        reason: 'blocked',
        removed: true,
      },
    ];
    for (const item of cases) {
      const bench = await started(completedSeed({ git: { ranges: PUSHED } }));
      await runFinish(bench, item.request);
      const released = bodies(bench).find((body) => body.startsWith('RELEASED'));
      expect(released === undefined ? undefined : /reason=(\S+)/u.exec(released)?.[1]).toBe(
        item.reason,
      );
      expect(bench.git.calls.some((call) => call.method === 'removeWorktree')).toBe(item.removed);
    }
    const outcomes: readonly Outcome[] = [
      'completed',
      'handed-off',
      'blocked',
      'paused',
      'failed',
      'ownership-lost',
    ];
    expect(outcomes.map((outcome) => RELEASE_OF[outcome])).toStrictEqual([
      'by-result',
      'by-result',
      'by-result',
      'none',
      'by-result',
      'none',
    ]);
    expect(outcomes.map((outcome) => WORKTREE_OF[outcome])).toStrictEqual([
      'remove',
      'remove',
      'remove-when-clean',
      'keep',
      'remove-unless-work',
      'remove-when-clean',
    ]);
  });

  it('[FIN-09B] a failed run that holds commits that are not pushed keeps its worktree and the trace says why, so the next run can resume it (valid)', async () => {
    const bench = await started(completedSeed({ git: { commits: 2 } }));
    await runFinish(bench, { from: 'release', outcome: 'failed', cause: 'gate-failed' });
    expect(bench.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
    expect(bodies(bench).at(-1)).toContain('worktree kept: /work/wt (commits are not pushed)');
  });

  it('[FIN-09C] a failed run with changed files keeps its worktree, and a failed run with a clean tree and no commit removes it (valid)', async () => {
    const dirty = await started(completedSeed({ git: { status: ['?? a.ts'] } }));
    await runFinish(dirty, { from: 'release', outcome: 'failed' });
    expect(dirty.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
    expect(bodies(dirty).at(-1)).toContain('worktree kept: /work/wt (1 files are not committed)');
    const clean = await started(completedSeed({ git: { commits: 0 } }));
    await runFinish(clean, { from: 'release', outcome: 'failed' });
    expect(
      clean.git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args),
    ).toStrictEqual([[WORKTREE, false]]);
  });

  it('[FIN-09D] a failed run whose worktree cannot be inspected keeps it, and a failed run that a person stopped keeps it although it holds nothing (invalid, exceptional)', async () => {
    const broken = await started(completedSeed());
    broken.git.failNext('log', 'fatal: bad object');
    await runFinish(broken, { from: 'release', outcome: 'failed' });
    expect(broken.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
    expect(bodies(broken).at(-1)).toContain('worktree kept: /work/wt (it could not be inspected');
    for (const stopping of ['drain', 'now'] as const) {
      const stopped = await started(completedSeed());
      await runFinish(stopped, { from: 'release', outcome: 'failed', stopping });
      expect(stopped.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
    }
  });

  it('[FIN-10] counts a failed run and sets a cooldown, a completed run resets the count', async () => {
    const failed = await started(completedSeed());
    await runFinish(failed, { from: 'release', outcome: 'failed', cause: 'boom' });
    expect(slotOf(failed)?.failedInRow).toBe(1);
    expect(failed.cell.get().counters.failedAt).toHaveLength(1);
    expect(failed.cell.get().cooldowns[0]).toMatchObject({
      issue: ISSUE,
      failures: 1,
      why: 'boom',
    });
    const done = await started(handoffSeed());
    await runFinish(done);
    expect(slotOf(done)?.failedInRow).toBe(0);
    expect(done.cell.get().cooldowns).toHaveLength(0);
  });

  it('[FIN-10c] a run that a drain stopped counts as no failure: no failed run, no slot failure and no cooldown (invalid)', async () => {
    const stopped = await started(completedSeed());
    const end = await runFinish(stopped, {
      from: 'release',
      outcome: 'stopped',
      cause: 'stopped-by-a-person',
    });
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'stopped' } });
    expect(slotOf(stopped)?.failedInRow).toBe(0);
    expect(stopped.cell.get().counters.failedAt).toStrictEqual([]);
    expect(stopped.cell.get().cooldowns).toStrictEqual([]);
    expect(bodies(stopped)[1]).toContain('reason=stopped');
    expect(bodies(stopped).at(-1)).toContain('outcome=stopped');
  });

  it('[FIN-10d] a stopped run leaves the cooldown and the failure count of an earlier run as they were (exceptional)', async () => {
    const stopped = await started(completedSeed());
    const before = { issue: ISSUE, until: '2026-12-21T10:00:00.000Z', why: 'boom', failures: 1 };
    await seedCooldowns(stopped, [before]);
    await runFinish(stopped, { from: 'release', outcome: 'stopped', cause: 'stopped-by-a-person' });
    expect(stopped.cell.get().cooldowns).toStrictEqual([before]);
  });

  it('[FIN-10e] a failure that the director makes adds to the director count and no model failure (valid)', async () => {
    const failed = await started(completedSeed());
    await runFinish(failed, { from: 'release', outcome: 'failed', cause: 'session-not-ready' });
    expect(failed.cell.get().cooldowns[0]).toMatchObject({
      issue: ISSUE,
      failures: 0,
      why: 'session-not-ready',
      director: { count: 1, cause: 'session-not-ready' },
    });
  });

  it('[FIN-10f] a model failure and a director failure count apart, and the old cooldown file with no director record counts as it says (valid)', async () => {
    const mixed = await started(completedSeed());
    await seedCooldowns(mixed, [
      {
        issue: ISSUE,
        until: '2026-12-21T10:00:00.000Z',
        why: 'prepare-failed: pnpm nx run website:sync',
        failures: 1,
        failedAt: isoOf(SAMPLE_TIME - 60_000),
      },
    ]);
    await runFinish(mixed, { from: 'release', outcome: 'failed', cause: 'result-invalid' });
    expect(mixed.cell.get().cooldowns[0]).toMatchObject({ failures: 2, why: 'result-invalid' });
  });

  it('[FIN-10g] a stopped run, then a director failure, leave the model failures of the item alone (exceptional)', async () => {
    const run = await started(completedSeed());
    await seedCooldowns(run, [
      {
        issue: ISSUE,
        until: '2026-12-21T10:00:00.000Z',
        why: 'boom',
        failures: 1,
        failedAt: isoOf(SAMPLE_TIME - 60_000),
      },
    ]);
    await runFinish(run, { from: 'release', outcome: 'failed', cause: 'start-exited' });
    expect(run.cell.get().cooldowns[0]).toMatchObject({
      failures: 1,
      director: { count: 1, cause: 'start-exited' },
    });
  });

  it('[FIN-10b] a completed run that did not move the stage sets the item cooldown without a failure', async () => {
    const stayed = await started(completedSeed());
    await runFinish(stayed);
    expect(slotOf(stayed)?.failedInRow).toBe(0);
    expect(stayed.cell.get().cooldowns[0]).toMatchObject({ issue: ISSUE, failures: 0 });
  });

  it('[FIN-11] the summary names the slot, issue, state, outcome and tokens', async () => {
    const bench = await started(completedSeed({ usage: sampleUsage(321, 2) }));
    const end = await runFinish(bench);
    expect(end).toMatchObject({
      kind: 'finished',
      summary: {
        slot: bench.input.slot,
        issue: ISSUE,
        state: 'plan',
        outcome: 'completed',
        tokens: 321,
      },
    });
  });
});

describe('finish: invalid input and refusals', () => {
  it('[FIN-12] answers a follow-up for an invalid result and fails after five intake rounds', async () => {
    const bad = JSON.stringify({ version: 1, runId: 'x' });
    const bench = await started(completedSeed({ resultText: bad }));
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.lines[0]).toContain('problems');
    const last = await started(completedSeed({ resultText: bad, run: { intakeRounds: 5 } }));
    expect(await runFinish(last)).toMatchObject({
      kind: 'finished',
      summary: { outcome: 'failed' },
    });
    expect(bodies(last).at(-1)).toContain('cause: result-invalid');
  });

  it('[FIN-13] answers a follow-up to commit and keep the push effect when the worktree is not clean', async () => {
    const rules = [
      {
        match: ['node', '--conditions=@better-effect/source'],
        output: {
          code: 1,
          stdout: 'worker-report: not clean (/work/wt)\n  files not committed: 1\n    a.ts',
        },
      },
    ];
    const bench = await started(completedSeed({ rules }));
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(bench.followUps[0]?.lines[0]).toContain('Do not run `git push`: the runner pushes.');
    expect(count(bench, 'RELEASED')).toBe(0);
  });

  it('[FIN-13b] a hand-off forward with a worktree that is not clean is refused with a follow-up, as the move of the stage does not excuse it (invalid)', async () => {
    const rules = [
      {
        match: ['node', '--conditions=@better-effect/source'],
        output: {
          code: 1,
          stdout: 'worker-report: not clean (/work/wt)\n  files not committed: 1\n    a.ts',
        },
      },
    ];
    const bench = await started(handoffSeed({ rules }), { [BODY]: PLAN_READY });
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'follow-up' });
    expect(count(bench, 'RELEASED')).toBe(0);
  });

  it('[FIN-13c] a self-check that cannot run ends the run as self-check-failed with no follow-up for the model, a director failure, and the claim released as stopped (exceptional)', async () => {
    const bench = await started(
      completedSeed({
        rules: [{ match: ['node', '--conditions=@better-effect/source'], error: 'failed' }],
      }),
    );
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(bench.followUps).toStrictEqual([]);
    expect(bodies(bench).some((body) => body.includes('reason=stopped'))).toBe(true);
    expect(bodies(bench).at(-1)).toContain('cause: self-check-failed');
    expect(bench.cell.get().cooldowns[0]).toMatchObject({
      failures: 0,
      why: 'self-check-failed',
      director: { count: 1, cause: 'self-check-failed' },
    });
  });

  it('[FIN-13d] a finish that comes back to a run whose stored outcome is stopped keeps the worktree and does not count a failure (valid)', async () => {
    const bench = await started(
      completedSeed({
        run: { outcome: 'stopped', cause: 'stopped-by-a-person', releaseReason: 'stopped' },
      }),
    );
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'stopped' } });
    expect(bench.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
    expect(bench.cell.get().cooldowns).toStrictEqual([]);
  });

  it('[FIN-14] fails after three not-clean rounds and still releases as stopped', async () => {
    const rules = [
      {
        match: ['node', '--conditions=@better-effect/source'],
        output: { code: 1, stdout: 'worker-report: not clean (/work/wt)\n    a.ts' },
      },
    ];
    const bench = await started(completedSeed({ rules, run: { gateRounds: 3 } }));
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(bodies(bench).some((body) => body.includes('reason=stopped'))).toBe(true);
  });

  it('[FIN-15] after a crash before any one write, a second finish does each part once', async () => {
    const probe = await started(handoffSeed(), { [BODY]: PLAN_READY });
    await runFinish(probe);
    const total = probe.tracker.calls.length + probe.git.calls.length;
    let fired = 0;
    for (let k = 1; k <= total; k += 1) {
      let seen = 0;
      const crash = (): void => {
        seen += 1;
        if (seen === k) {
          fired += 1;
          panic('crash');
        }
      };
      const bench = await started(handoffSeed({ crash }), { [BODY]: PLAN_READY });
      for (let n = 0; n < total; n += 1) {
        for (const method of [
          'postComment',
          'deleteRef',
          'swapLabel',
          'createRef',
          'removeLabel',
          'issue',
          'comments',
          'claimRefs',
          'openPullOf',
          'pull',
          'dependencies',
        ] as const)
          bench.tracker.before(method, crash);
      }
      let end = await runFinish(bench);
      for (let again = 0; again < 3 && end.kind !== 'finished' && end.kind !== 'no-run'; again += 1)
        end = await runFinish(bench);
      expect(end.kind === 'finished' || end.kind === 'no-run', `crash at ${String(k)}`).toBe(true);
      expect(count(bench, 'PLAN'), `crash at ${String(k)}`).toBe(1);
      expect(count(bench, 'RELEASED'), `crash at ${String(k)}`).toBe(1);
      expect(count(bench, 'TRACE'), `crash at ${String(k)}`).toBe(1);
      expect(bench.tracker.labelsOf(ISSUE), `crash at ${String(k)}`).toStrictEqual([
        'stage:plan-review',
      ]);
      expect(slotOf(bench)?.run, `crash at ${String(k)}`).toBeNull();
    }
    expect(fired).toBeGreaterThan(15);
  });

  it('[FIN-16] a second finish after the end writes nothing', async () => {
    const bench = await started(completedSeed());
    await runFinish(bench);
    const before = bodies(bench).length;
    const again = await runFinish(bench);
    expect(again).toStrictEqual({ kind: 'no-run' });
    expect(bodies(bench)).toHaveLength(before);
  });

  it('[FIN-17] answers busy when a finish of the slot is running', async () => {
    const bench = await started(completedSeed());
    bench.running.add(bench.input.slot);
    expect(await runFinish(bench)).toStrictEqual({ kind: 'busy' });
    expect(bodies(bench)).toHaveLength(1);
  });

  it('[FIN-18] another claim in another state: nothing posted but the trace, own ref deleted', async () => {
    const taken = {
      ...claimComment(950, 'someone/else/slot@20261218T095500Z', 'plan-review'),
      author: 'someone',
      createdAt: '2026-12-18T10:00:30Z',
    };
    const bench = await started(handoffSeed({ comments: [taken] }), { [BODY]: PLAN_READY });
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'ownership-lost' } });
    expect(firstWords(bench)).toStrictEqual(['CLAIM', 'CLAIM', 'TRACE']);
    expect(bench.git.shaPushes).toHaveLength(0);
    expect(bench.tracker.refs()).not.toContain(slotOf(bench)?.run?.claimRef ?? '');
    expect(bench.beatLog).toContain('stop');
  });

  it('[FIN-19] ownership unknown (unrecognized) for the whole budget and past the lease: no write but the one TRACE that is tried, the slot is freed', async () => {
    const bench = await started(completedSeed({ run: { leaseUntil: '2026-12-18T09:00:00Z' } }));
    for (let n = 0; n < 2; n += 1) bench.tracker.failNext('comments', 'unrecognized');
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(mutating(bench)).toStrictEqual(['postComment']);
    expect(firstWords(bench)).toStrictEqual(['CLAIM', 'TRACE']);
    expect(slotOf(bench)?.run).toBeNull();
  });

  it('[FIN-20] a push by the session ends failed, notifies once and posts no effect', async () => {
    const pushed = 'c'.repeat(40);
    const bench = await started(
      handoffSeed({
        git: {
          remote: { 'issue-3562': pushed, main: 'a'.repeat(40) },
          own: [pushed],
          head: 'a'.repeat(40),
        },
      }),
      { [BODY]: PLAN_READY },
    );
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(
      bench.core.calls.filter(
        (call) =>
          call.method === 'label' && JSON.stringify(call.args).includes('parked: session-pushed'),
      ),
    ).toHaveLength(1);
    expect(count(bench, 'PLAN')).toBe(0);
    expect(slotOf(bench)?.session.state).toBe('needs-person');
    expect(bench.cell.get().holds).toMatchObject([
      { scope: 'slot:mbp-worker-1', cause: 'session-pushed', evidence: 'c'.repeat(40) },
    ]);
    expect(bodies(bench).at(-1)).toContain('cause: session-pushed');
  });

  it('[FIN-21] a foreign marker after the claim ends failed as item-changed', async () => {
    const foreign = {
      ...claimComment(901),
      author: 'someone',
      createdAt: '2026-12-18T09:59:30Z',
      body: 'PLAN READY round=1 planner=other model=m',
    };
    const bench = await started(handoffSeed({ comments: [foreign] }), { [BODY]: PLAN_READY });
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(bodies(bench).at(-1)).toContain('cause: item-changed');
    expect(bench.tracker.labelsOf(ISSUE)).toStrictEqual(['stage:plan']);
  });

  it('[FIN-22] a foreign process keeps the worktree and the trace names it', async () => {
    const bench = await started(
      completedSeed({
        git: { processes: { [WORKTREE]: [{ pid: 77, command: 'node server.js' }] } },
      }),
    );
    await runFinish(bench);
    expect(bench.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
    expect(bodies(bench).at(-1)).toContain(
      'worktree kept: /work/wt (process 77 node server.js still works in it)',
    );
  });

  it('[FIN-33] the finish signals only the build daemon that it saw as a live process of the worktree, by the pid of the process list and never by a pid from a file, and never runs nx daemon --stop (valid)', async () => {
    const script = `${WORKTREE}/node_modules/.pnpm/nx@24.0.6/node_modules/nx/dist/src/daemon/server/start.js`;
    const bench = await started(
      completedSeed({
        rules: [
          {
            match: ['ps', '-o', 'args=', '-p', '77'],
            output: { stdout: `/usr/local/bin/node ${script}\n` },
          },
        ],
        git: {
          processes: { [WORKTREE]: [{ pid: 77, command: `/usr/local/bin/node ${script}` }] },
        },
      }),
    );
    await runFinish(bench);
    const words = bench.exec.calls.map((call) => [call.command, ...call.args].join(' '));
    expect(words.filter((line) => line.startsWith('kill'))).toStrictEqual(['kill -TERM 77']);
    expect(words.indexOf('ps -o args= -p 77')).toBeLessThan(words.indexOf('kill -TERM 77'));
    expect(words.some((line) => line.includes('daemon'))).toBe(false);
  });

  it('[FIN-34] a process that is not the nx daemon of the worktree is never signalled, and the worktree stays (invalid)', async () => {
    const bench = await started(
      completedSeed({
        git: {
          processes: {
            [WORKTREE]: [
              { pid: 78, command: 'node server.js' },
              {
                pid: 79,
                command: `node /elsewhere/node_modules/nx/dist/src/daemon/server/start.js`,
              },
            ],
          },
        },
      }),
    );
    await runFinish(bench);
    expect(bench.exec.calls.some((call) => call.command === 'kill')).toBe(false);
    expect(bench.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
  });

  it('[FIN-35] the finish writes the ended file of the run into its run folder, so that a later start can prove that the run is over (valid)', async () => {
    const bench = await started(completedSeed());
    const { run } = await import('@better-effect/kernel');
    expect(await run(bench.files.runs.exists(SAMPLE_RUN_DIR, 'run-ended.json'))).toStrictEqual({
      kind: 'ok',
      value: false,
    });
    await runFinish(bench);
    const text = await run(bench.files.runs.read(SAMPLE_RUN_DIR, 'run-ended.json'));
    expect(text.kind === 'ok' ? text.value?.split('\n')[0] : undefined).toBe(SAMPLE_RUN);
  });

  it('[FIN-36] a worktree that holds ignored files outside the build folders is kept by the finish that removes unless work, and the trace says so (invalid)', async () => {
    const bench = await started(
      completedSeed({ git: { ignored: { [WORKTREE]: ['node_modules/', 'notes/agent.md'] } } }),
    );
    await runFinish(bench, { from: 'release', outcome: 'failed' });
    expect(bench.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
    expect(bodies(bench).at(-1)).toContain(
      'worktree kept: /work/wt (1 ignored files are not committed)',
    );
  });

  it('[FIN-131] a blocked or failed run whose head is only the merge of main leaves no worktree, and a changed file or a commit on top keeps it (valid, invalid)', async () => {
    const [head, pushed, main] = ['e'.repeat(40), 'c'.repeat(40), 'd'.repeat(40)];
    const merge = { [head]: [pushed, main] };
    const ranges = {
      [`${WORKTREE} origin/main..HEAD`]: 3,
      [`${WORKTREE} origin/issue-3562..HEAD`]: 5,
      [`${WORKTREE} origin/issue-3562..${pushed}`]: 0,
      [`${WORKTREE} origin/main..${main}`]: 0,
    };
    const cases = [
      { git: { head, ranges, parents: merge }, gone: true },
      { git: { head, ranges, parents: merge, status: ['?? a.ts'] }, gone: false },
      { git: { head, ranges, parents: { [head]: [main] } }, gone: false },
    ];
    for (const outcome of ['blocked', 'failed'] as const) {
      for (const { git, gone } of cases) {
        const bench = await started(
          completedSeed({
            git,
            effects: [
              { kind: 'comment', on: 'issue', marker: 'needs-a-person', bodyFile: BODY },
              { kind: 'add-label', label: 'wait:owner' },
            ],
            result: { outcome, releaseReason: 'blocked', cause: 'asks' },
          }),
          { [BODY]: 'NEEDS-HUMAN' },
        );
        await (outcome === 'failed'
          ? runFinish(bench, { from: 'release', outcome })
          : runFinish(bench));
        const removed = bench.git.calls.some((call) => call.method === 'removeWorktree');
        expect(removed, outcome).toBe(gone);
      }
    }
  });

  it('[FIN-37] a worktree that holds an ignored file outside the build folders is kept in every mode that removes, and the build folders alone do not keep it (invalid)', async () => {
    const outcomes: readonly ResultOutcome[] = ['completed', 'blocked'];
    for (const outcome of outcomes) {
      const bench = await started(
        completedSeed({
          result: { outcome, releaseReason: outcome === 'blocked' ? 'blocked' : 'done' },
          git: {
            ranges: PUSHED,
            ignored: { [WORKTREE]: ['node_modules/', 'ai-plans/blocker-notes.md'] },
          },
        }),
      );
      await runFinish(bench);
      expect(
        bench.git.calls.some((call) => call.method === 'removeWorktree'),
        outcome,
      ).toBe(false);
      if (outcome === 'completed') {
        expect(bodies(bench).at(-1)).toContain(
          'worktree kept: /work/wt (1 ignored files are not committed)',
        );
      }
    }
    const clean = await started(
      completedSeed({ git: { ignored: { [WORKTREE]: ['node_modules/', 'dist/', '.nx/'] } } }),
    );
    await runFinish(clean);
    expect(clean.git.calls.some((call) => call.method === 'removeWorktree')).toBe(true);
  });

  it('[FIN-38] a process list that cannot be read keeps the worktree and the trace says the processes could not be listed (exceptional)', async () => {
    const bench = await started(completedSeed());
    bench.git.failNext('processesIn', 'lsof: not found');
    bench.git.failNext('processesIn', 'lsof: not found');
    await runFinish(bench);
    expect(bench.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
    expect(bodies(bench).at(-1)).toContain(
      'worktree kept: /work/wt (the processes could not be listed)',
    );
  });

  it('[FIN-39] a worktree with no mark, with a mark that cannot be read, or with the mark of another run is kept and never removed (invalid)', async () => {
    const none = await started(completedSeed({ git: { marks: {} } }));
    none.git.failNext('readWorktreeMark', 'unreadable');
    await runFinish(none);
    expect(none.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
    expect(bodies(none).at(-1)).toContain('worktree kept: /work/wt (its mark could not be read)');
    const bare = await started(completedSeed({ git: { marks: {} } }));
    await runFinish(bare);
    expect(bare.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
    expect(bodies(bare).at(-1)).toContain('worktree kept: /work/wt (it has no mark of this run)');
    const other = await started(completedSeed({ git: { marks: { [WORKTREE]: 'x/y/z@1' } } }));
    await runFinish(other);
    expect(other.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
    expect(bodies(other).at(-1)).toContain('worktree kept: /work/wt (it belongs to another run)');
  });

  it('[FIN-40] a scratch worktree of the run is removed without force only when it is clean, holds no ignored work, runs no process and holds no commit that is not pushed (valid)', async () => {
    const scratch = `${SCRATCH}/red-review-7`;
    const bench = await started(
      completedSeed({
        git: {
          worktrees: [
            { path: WORKTREE, head: 'a'.repeat(40), branch: 'issue-3562' },
            { path: scratch, head: 'b'.repeat(40), branch: undefined },
          ],
          marks: { ...OWN_MARK, [scratch]: SAMPLE_RUN },
          ignored: { [scratch]: ['node_modules/', '.nx/'] },
        },
      }),
    );
    await runFinish(bench);
    const removals = bench.git.calls.filter((call) => call.method === 'removeWorktree');
    expect(removals.map((call) => call.args)).toStrictEqual([
      [WORKTREE, false],
      [scratch, false],
    ]);
  });

  it('[FIN-41] a scratch worktree with an uncommitted file, an ignored work file, a process, unpushed commits, no mark or the mark of another run is kept (invalid)', async () => {
    const scratch = `${SCRATCH}/red-review-7`;
    const listed = [
      { path: WORKTREE, head: 'a'.repeat(40), branch: 'issue-3562' },
      { path: scratch, head: 'b'.repeat(40), branch: undefined },
    ];
    const marked = { ...OWN_MARK, [scratch]: SAMPLE_RUN };
    const cases: readonly {
      readonly name: string;
      readonly git: NonNullable<FinishSeed['git']>;
    }[] = [
      { name: 'dirty', git: { statuses: { [scratch]: ['?? merge.txt'] } } },
      { name: 'ignored', git: { ignored: { [scratch]: ['ai-plans/note.md'] } } },
      {
        name: 'process',
        git: { processes: { [scratch]: [{ pid: 5, command: 'node server.js' }] } },
      },
      {
        name: 'unpushed',
        git: {
          ranges: { [`${scratch} origin/main..HEAD`]: 2 },
          remote: { 'issue-3562': 'c'.repeat(40) },
        },
      },
      { name: 'no mark', git: { marks: OWN_MARK } },
      { name: 'other run', git: { marks: { ...OWN_MARK, [scratch]: 'x/y/z@1' } } },
    ];
    for (const item of cases) {
      const bench = await started(
        completedSeed({
          git: { worktrees: listed, marks: marked, ...item.git },
        }),
      );
      await runFinish(bench);
      const removed = bench.git.calls
        .filter((call) => call.method === 'removeWorktree')
        .map((call) => call.args[0]);
      expect(removed.includes(scratch), item.name).toBe(false);
      expect(
        bench.git.calls.some((call) => call.method === 'removeWorktree' && call.args[1] === true),
        item.name,
      ).toBe(false);
    }
  });

  it('[FIN-23] no telemetry gives unknown tokens and cost', async () => {
    const bench = await started(
      completedSeed({ usage: gapUsage('no-telemetry', SAMPLE_PRICE_DATE) }),
    );
    const end = await runFinish(bench);
    expect(bodies(bench).at(-1)).toContain(
      'tokens=unknown tokens-in=unknown tokens-cached=unknown tokens-out=unknown cost=unknown',
    );
    expect(end).toMatchObject({ kind: 'finished', summary: { tokens: undefined } });
  });

  it('[FIN-24] another run mark at the path keeps the worktree', async () => {
    const bench = await started(completedSeed());
    const { run } = await import('@better-effect/kernel');
    await run(bench.git.markWorktree(WORKTREE, 'someone/else@1', 'inst'));
    await runFinish(bench);
    expect(bench.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
    expect(bodies(bench).at(-1)).toContain('it belongs to another run');
  });

  it('[FIN-25] an existing TRACE of the run is not posted again', async () => {
    const trace = {
      ...claimComment(960),
      createdAt: '2026-12-18T10:00:40Z',
      body: `TRACE worker=${SAMPLE_AGENT} model=${SAMPLE_MODEL} run=${SAMPLE_RUN} outcome=completed off-path=0 tokens=1 cost=1\nread: x`,
    };
    const bench = await started(completedSeed({ comments: [trace] }));
    await runFinish(bench);
    expect(count(bench, 'TRACE')).toBe(1);
  });

  it('[FIN-26] an existing RELEASED of the run is not posted again and ownership is not lost', async () => {
    const released = {
      ...claimComment(961),
      createdAt: '2026-12-18T10:00:20Z',
      body: `RELEASED stage=plan worker=${SAMPLE_AGENT} lease-until=none reason=done run=${SAMPLE_RUN}`,
    };
    const bench = await started(completedSeed({ comments: [released] }));
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'completed' } });
    expect(count(bench, 'RELEASED')).toBe(1);
  });

  it('[FIN-27] a fourth pause ends failed', async () => {
    const bench = await started(
      completedSeed({
        noReleaseReason: true,
        result: { outcome: 'paused' },
        run: { pausedRounds: 3 },
      }),
    );
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(bodies(bench).at(-1)).toContain('cause: paused-too-often');
  });

  it('[FIN-28] holds the beat before the ref is deleted and stops it after the release (valid)', async () => {
    const bench = await started(completedSeed());
    bench.tracker.before('deleteRef', () => {
      bench.beatLog.push('deleteRef');
    });
    await runFinish(bench);
    expect(bench.beatLog.slice(0, 3)).toStrictEqual(['hold', 'deleteRef', 'stop']);
  });

  it('[FIN-29] a tracker that refuses every release write past the lease posts no release, tries the TRACE once and still frees the slot', async () => {
    const bench = await started(completedSeed({ run: { leaseUntil: '2026-12-18T09:00:00Z' } }));
    for (let n = 0; n < 3; n += 1) bench.tracker.failNext('deleteRef', 'outage');
    const end = await runFinish(bench);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'failed' } });
    expect(count(bench, 'RELEASED')).toBe(0);
    expect(count(bench, 'TRACE')).toBe(1);
    expect(slotOf(bench)?.run).toBeNull();
  });

  it('[FIN-30] never starts or closes a workspace and never notifies on a normal end', async () => {
    const bench = await started(completedSeed());
    await runFinish(bench);
    expect(bench.core.calls).toHaveLength(0);
  });
});

describe('finish: pure parts', () => {
  it('[FIN-31] afterRun leaves the state alone when the slot has no run', () => {
    const state = sampleState();
    expect(
      afterRun(
        state,
        'none',
        {
          outcome: 'failed',
          released: 'stopped',
          made: false,
          cause: 'x',
          kept: false,
          moved: false,
          stage: 'red',
        },
        0,
        1,
        1,
        ITEM_FAILURE_WINDOW_MS,
        END_WINDOWS,
      ),
    ).toBe(state);
  });

  it('[FIN-31B] a deterministic director failure never skips the item however often it repeats, and two model failures skip it, whatever comes between (valid, exceptional)', () => {
    const causes = (list: readonly string[]): readonly (string | undefined)[] => {
      let state = ranState();
      const skips: (string | undefined)[] = [];
      for (const cause of list) {
        state = failedWith(state, cause);
        const cooldown = state.cooldowns[0];
        skips.push(cooldown === undefined ? undefined : skipWhyOf(cooldown, WINDOW));
      }
      return skips;
    };
    expect(
      causes(Array.from({ length: 5 }, () => 'prepare-failed: pnpm nx run website:sync')),
    ).toStrictEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(causes(['result-invalid', 'start-exited', 'result-invalid'])).toStrictEqual([
      undefined,
      undefined,
      MODEL_TWICE,
    ]);
    expect(causes(['result-invalid', 'start-exited', 'start-exited'])).toStrictEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('[FIN-31C] only the model failures skip an item, in any order with director failures: two model failures skip, and one model failure with any number of director failures does not (invalid)', () => {
    const kinds = ['result-invalid', 'start-exited'] as const;
    const orders = kinds.flatMap((a) => kinds.flatMap((b) => kinds.map((c) => [a, b, c] as const)));
    const skippedBeforeThird = orders.map((order) => {
      const state = failedAll(order.slice(0, 2));
      const cooldown = state.cooldowns[0];
      return cooldown === undefined ? false : skipWhyOf(cooldown, WINDOW) !== undefined;
    });
    expect(skippedBeforeThird).toStrictEqual([
      true,
      true,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
    const afterThree = orders.map((order) => {
      const cooldown = failedAll(order).cooldowns[0];
      return cooldown === undefined ? false : skipWhyOf(cooldown, WINDOW) !== undefined;
    });
    expect(afterThree).toStrictEqual([true, true, true, false, true, false, false, false]);
  });

  it('[FIN-31D] a model failure survives a director failure and a blocked run with a director-side cause between (invalid)', () => {
    const state = failedWith(ranState(), 'result-invalid');
    const between = afterRun(
      state,
      SLOT,
      {
        outcome: 'blocked',
        released: 'blocked',
        made: false,
        cause: 'outage',
        kept: false,
        moved: true,
        stage: 'red',
      },
      1,
      1,
      1,
      ITEM_FAILURE_WINDOW_MS,
      END_WINDOWS,
    );
    const last = failedWith(withRun(between), 'result-invalid').cooldowns[0];
    expect(last).toMatchObject({ failures: 2 });
    expect(last === undefined ? undefined : skipWhyOf(last, WINDOW)).toBe(MODEL_TWICE);
    const mixed = failedAll(['result-invalid', 'start-exited', 'result-invalid']).cooldowns[0];
    expect(mixed === undefined ? undefined : skipWhyOf(mixed, WINDOW)).toBe(MODEL_TWICE);
  });

  it('[FIN-31E] a failed run with a model cause sets failedAt to the time of that run and adds one, and a director-side cause adds no failedAt and no model failure (valid, invalid)', () => {
    const once = failedWith(ranState(), 'result-invalid').cooldowns[0];
    expect(once).toStrictEqual({
      issue: ISSUE,
      until: isoOf(2),
      why: 'result-invalid',
      failures: 1,
      failedAt: isoOf(1),
      stage: 'red',
    });
    const director = failedWith(ranState(), 'start-exited').cooldowns[0];
    expect(director).toStrictEqual({
      issue: ISSUE,
      until: isoOf(300_001),
      why: 'start-exited',
      failures: 0,
      director: { count: 1, cause: 'start-exited', at: isoOf(1), stage: 'red' },
    });
    const mixed = failedWith(failedWith(ranState(), 'result-invalid'), 'start-exited').cooldowns[0];
    expect(mixed).toMatchObject({ failures: 1, failedAt: isoOf(1) });
  });

  it('[FIN-31F] the next model failure moves failedAt to its own time, so the window runs from the newest failure (valid)', () => {
    const first = failedWith(ranState(), 'result-invalid');
    const second = afterRun(
      withRun(first),
      SLOT,
      {
        outcome: 'failed',
        released: 'stopped',
        made: false,
        cause: 'result-invalid',
        kept: false,
        moved: false,
        stage: 'red',
      },
      5_000,
      1,
      1,
      ITEM_FAILURE_WINDOW_MS,
      END_WINDOWS,
    );
    expect(second.cooldowns[0]).toMatchObject({ failures: 2, failedAt: isoOf(5_000) });
  });

  it('[FIN-31G] a run that moves the stage label resets the model count and drops failedAt, and the next failure counts as the first (valid)', () => {
    const state = failedWith(failedWith(ranState(), 'result-invalid'), 'result-invalid');
    expect(state.cooldowns[0]).toMatchObject({ failures: 2 });
    const moved = afterRun(
      withRun(state),
      SLOT,
      {
        outcome: 'completed',
        released: 'done',
        made: true,
        cause: undefined,
        kept: false,
        moved: true,
        stage: 'red',
      },
      9_000,
      1,
      1,
      ITEM_FAILURE_WINDOW_MS,
      END_WINDOWS,
    );
    expect(moved.cooldowns[0]?.failures).toBe(0);
    expect(moved.cooldowns[0]).not.toHaveProperty('failedAt');
    const again = failedWith(withRun(moved), 'result-invalid').cooldowns[0];
    expect(again).toMatchObject({ failures: 1, failedAt: isoOf(1) });
  });

  it('[FIN-31H] a run that moves the stage label with no model work still resets a cooldown that only holds failures, and a run that does not move keeps them (valid, invalid)', () => {
    const state = failedWith(failedWith(ranState(), 'result-invalid'), 'result-invalid');
    const end = (moved: boolean) =>
      afterRun(
        withRun(state),
        SLOT,
        {
          outcome: 'handed-off',
          released: 'handoff',
          made: false,
          cause: undefined,
          kept: false,
          moved,
          stage: 'red',
        },
        9_000,
        1,
        1,
        ITEM_FAILURE_WINDOW_MS,
        END_WINDOWS,
      );
    expect(end(true).cooldowns[0]).toMatchObject({ failures: 0 });
    expect(end(true).cooldowns[0]).not.toHaveProperty('failedAt');
    expect(end(false).cooldowns[0]).toMatchObject({ failures: 2, failedAt: isoOf(1) });
  });

  it('[FIN-31I] a moved run clears the director count of the cooldown (exceptional)', () => {
    const state = failedWith(failedWith(ranState(), 'result-invalid'), 'start-exited');
    const moved = afterRun(
      withRun(state),
      SLOT,
      {
        outcome: 'completed',
        released: 'done',
        made: true,
        cause: undefined,
        kept: false,
        moved: true,
        stage: 'red',
      },
      9_000,
      1,
      1,
      ITEM_FAILURE_WINDOW_MS,
      END_WINDOWS,
    );
    expect(moved.cooldowns[0]).toStrictEqual({
      issue: ISSUE,
      until: isoOf(9_001),
      why: 'completed',
      failures: 0,
    });
  });

  it('[FIN-31J] two failures 30 hours apart in one start count as one each time: the count ages inside the start (valid)', () => {
    const first = failedWith(ranState(), 'gate-failed: preflight');
    const t2 = 30 * HOUR;
    const second = runAt(first, {}, t2);
    expect(second.cooldowns[0]).toMatchObject({ failures: 1, failedAt: isoOf(t2) });
    expect(
      skipWhyOf(onlyCooldown(second), { now: t2 + HOUR, ms: ITEM_FAILURE_WINDOW_MS }),
    ).toBeUndefined();
    const third = runAt(second, {}, t2 + HOUR);
    expect(third.cooldowns[0]).toMatchObject({ failures: 2, failedAt: isoOf(t2 + HOUR) });
  });

  it('[FIN-31K] a record with a count of 2 and a failedAt older than the window starts from 0 at the next failure, so the item is not skipped (valid)', () => {
    const old: Cooldown = {
      issue: ISSUE,
      until: isoOf(0),
      why: 'gate',
      failures: 2,
      failedAt: isoOf(0),
      stage: 'red',
    };
    const t3 = 25 * HOUR;
    const after = runAt({ ...ranState(), cooldowns: [old] }, {}, t3);
    expect(after.cooldowns[0]).toMatchObject({ failures: 1, failedAt: isoOf(t3) });
    expect(
      skipWhyOf(onlyCooldown(after), { now: t3 + HOUR, ms: ITEM_FAILURE_WINDOW_MS }),
    ).toBeUndefined();
  });

  it('[FIN-31L] a failed run that moved the label does not reset the count, so five failures in a row are skipped from the second on (invalid)', () => {
    let state = ranState();
    const skips: (string | undefined)[] = [];
    for (let at = 1; at <= 5; at += 1) {
      state = runAt(state, { cause: 'effect-refused', moved: true }, at * HOUR);
      skips.push(
        skipWhyOf(onlyCooldown(state), {
          now: at * HOUR + 1,
          ms: ITEM_FAILURE_WINDOW_MS,
        }),
      );
    }
    expect(state.cooldowns[0]).toMatchObject({ failures: 5 });
    expect(skips.map((skip) => skip !== undefined)).toStrictEqual([false, true, true, true, true]);
  });

  it('[FIN-31M] a failure at another stage than the record starts the count again, and one at the same stage adds to it (valid)', () => {
    const red = runAt(ranState(), { stage: 'red' }, HOUR);
    const again = runAt(red, { stage: 'red' }, 2 * HOUR);
    expect(again.cooldowns[0]).toMatchObject({ failures: 2, stage: 'red' });
    const green = runAt(again, { stage: 'green' }, 3 * HOUR);
    expect(green.cooldowns[0]).toMatchObject({
      failures: 1,
      stage: 'green',
      failedAt: isoOf(3 * HOUR),
    });
  });

  it('[FIN-31N] a run that the cap bound cut sets the cooldown and counts one try with failedAt and stage, and adds to neither breaker (valid)', () => {
    const base = ranState();
    const cut = { outcome: 'stopped', released: 'stopped', cause: CAP_DRAIN_CAUSE } as const;
    const first = runAt(base, cut, HOUR);
    expect(first.cooldowns).toStrictEqual([
      {
        issue: ISSUE,
        until: isoOf(HOUR + 1_800_000),
        why: CAP_DRAIN_CAUSE,
        failures: 1,
        failedAt: isoOf(HOUR),
        stage: 'red',
      },
    ]);
    expect(first.slots[0]?.failedInRow).toBe(0);
    expect(first.counters.failedAt).toStrictEqual([]);
    const second = runAt(first, cut, 3 * HOUR);
    expect(second.cooldowns[0]).toMatchObject({ failures: 2 });
    expect(skipWhyOf(onlyCooldown(second), { now: 4 * HOUR, ms: ITEM_FAILURE_WINDOW_MS })).toBe(
      `failed 2 runs in 24 hours, pickable again at ${isoOf(3 * HOUR + ITEM_FAILURE_WINDOW_MS)}`,
    );
  });

  it('[FIN-31O] a stop by a person sets no cooldown and counts no failure, and does not erase an older count (invalid)', () => {
    const counted = failedWith(ranState(), 'result-invalid');
    const stopped = runAt(
      counted,
      { outcome: 'stopped', released: 'stopped', cause: STOP_CAUSE },
      2 * HOUR,
    );
    expect(stopped.cooldowns).toStrictEqual(counted.cooldowns);
    expect(
      runAt(ranState(), { outcome: 'stopped', released: 'stopped', cause: STOP_CAUSE }, 1)
        .cooldowns,
    ).toStrictEqual([]);
  });

  it('[FIN-32] traceBody lists off-path lines, the cause and the kept worktree', () => {
    const text = traceBody({
      agentId: SAMPLE_AGENT,
      model: SAMPLE_MODEL,
      runId: SAMPLE_RUN,
      outcome: 'failed',
      offPath: [{ kind: 'guess', file: 'a.md', missing: 'the rule' }],
      usage: { ...gapUsage('no-telemetry', SAMPLE_PRICE_DATE), cost: 3 },
      record: SAMPLE_RECORD,
      steps: [],
      read: ['ai-sdlc/a.md', 'other/b.md'],
      selfCheck: 'clean',
      cause: 'boom',
      summary: undefined,
      kept: ['worktree kept: /w (why)'],
      route: undefined,
      retry: 'retry in handle-a-refused-write: outage add-label attempt 3 of 3',
      stop: undefined,
      processFolder: 'ai-sdlc',
    });
    expect(text).toContain(
      'off-path=1 tokens=unknown tokens-in=unknown tokens-cached=unknown tokens-out=unknown cost=3.0000',
    );
    expect(text).toContain('read: a.md other/b.md');
    expect(text).toContain('guess in a.md: the rule');
    expect(text).toContain('cause: boom');
    expect(text).toContain('worktree kept: /w (why)');
    expect(text).toContain('retry in handle-a-refused-write');
  });
});
