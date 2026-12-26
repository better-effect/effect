import { op, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { claimBody, sampleClaimed } from '@better-effect/zf-claims/testkit';
import { serialLock } from '@better-effect/zf-model';
import type { PlanReviewConfig } from '@better-effect/zf-model';
import { ExecError } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import {
  SAMPLE_ISSUE,
  SAMPLE_RUN,
  SAMPLE_SHA,
  SAMPLE_SLOT,
  fakeTracker,
  sampleConfig,
  sampleIssue,
  sampleKnowledge,
  sampleRun,
  sampleSlot,
  sampleState,
  stopper,
} from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { prepareContextOf } from '../src/wiring-deps.ts';
import { withPlanRefresh } from '../src/wiring-plan-refresh.ts';
import { orderWithRedChecks } from '../src/wiring-red-checks.ts';
import { testDeps, testHeavy } from './support/context.ts';

const LOGIN = 'octo';
const OLD = 'a'.repeat(40);
const PLAN = `Base: ${OLD}\n`;
const MOVED = `Base: ${SAMPLE_SHA}\n`;
const SPAN = { base: OLD, main: SAMPLE_SHA };
const MECHANICAL = JSON.stringify({
  case: 'mechanical',
  ...SPAN,
  notes: ['note: moved'],
  body: MOVED,
});
const REAL = JSON.stringify({ case: 'real', ...SPAN, files: ['src/a.ts'], details: ['src/a.ts'] });
const LATE = new ExecError({
  message: 'node: no end after 15000 ms',
  command: ['node'],
  reason: 'timeout',
});
const RUNNER: PlanReviewConfig = { movedBase: 'runner', baseReturns: 2 };
const STEP_MS = 1000;
const TURNS = 200;

function commentOf(id: number, body: string) {
  return {
    id,
    url: `https://github.com/o/r/issues/1#issuecomment-${String(id)}`,
    author: LOGIN,
    trusted: true,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    body,
  };
}

async function prepared(
  stdout: string | undefined,
  planReview?: PlanReviewConfig,
  holder = SAMPLE_RUN,
) {
  const state = sampleState({
    slots: [
      sampleSlot({
        slot: SAMPLE_SLOT,
        run: sampleRun({ runId: SAMPLE_RUN, issue: SAMPLE_ISSUE, state: 'plan-review' }),
      }),
    ],
  });
  const base = testDeps({
    state,
    git: { head: SAMPLE_SHA, remote: { 'origin/main': SAMPLE_SHA } },
  });
  const issue = sampleIssue({
    number: SAMPLE_ISSUE,
    labels: ['stage:plan-review'],
    body: PLAN,
  });
  const comments = [
    commentOf(1, `PLAN READY round=1 worker=${LOGIN} model=m`),
    commentOf(
      2,
      claimBody({ stage: 'plan-review', run: holder, leaseUntil: '2026-12-31T00:00:00Z' }),
    ),
  ];
  const tracker = fakeTracker(
    {
      repository: base.plan.repository,
      login: LOGIN,
      issues: [issue],
      comments: { [SAMPLE_ISSUE]: comments },
    },
    base.clock,
  );
  const asked: string[] = [];
  const limits: (number | undefined)[] = [];
  const exec: Exec = (input) =>
    op<{ errors: ExecError }>('refresh-exec')(async (ctx) => {
      const isRefresh = input.args.includes('--refresh');
      if (isRefresh) {
        asked.push(input.cwd ?? '');
        limits.push(input.timeout);
        if (stdout === undefined) return ctx.fail(LATE);
      }
      return Promise.resolve({ code: 0, stdout: isRefresh ? (stdout ?? '') : '', stderr: '' });
    });
  const c: WiringContext = {
    plan: {
      ...base.plan,
      config: sampleConfig({
        roomPrepareStages: [],
        ...(planReview === undefined ? {} : { planReview }),
      }),
    },
    deps: { ...base.deps, exec },
    core: base.core,
    tracker,
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge({
      markerTexts: new Map([['plan-ready', '`PLAN READY round=<r> worker=<id>`']]),
    }),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
  const claimed = sampleClaimed({ issue: SAMPLE_ISSUE, state: 'plan-review' });
  const main = { mainSha: SAMPLE_SHA, dirty: [], newerSelf: false };
  const context = prepareContextOf(c, { claimed, base: main, signal: stopper().signal });
  const ended: string[] = [];
  const work = run(orderWithRedChecks(c, withPlanRefresh(c, context, claimed), claimed)).finally(
    () => {
      ended.push('ended');
    },
  );
  while (ended.length === 0) {
    for (let turn = 0; turn < TURNS; turn += 1) await Promise.resolve();
    await base.clock.advance(STEP_MS);
  }
  const made = await work;
  const kind = made.kind === 'ok' ? made.value.kind : made.kind;
  const after = await run(tracker.issue(SAMPLE_ISSUE));
  const inputs = Object.entries(base.files.runFiles()).filter(([file]) =>
    file.includes('/inputs/'),
  );
  return {
    kind,
    asked,
    limits,
    body: after.kind === 'ok' ? after.value.body : after.kind,
    given: inputs.some(([, text]) => text.includes(MOVED.trim())),
    record: Object.entries(base.files.runFiles()).find(([file]) =>
      file.endsWith('/plan-refresh.json'),
    )?.[1],
    report: inputs.find(([file]) => file.endsWith('/plan-refresh.md'))?.[1],
    mainClone: c.plan.mainClone,
  };
}

describe('the order of a plan review on a moved main: unit tests generated from this BDD description: Given a claimed plan review and a main that moved, When the runner prepares the order, Then with the key planReview.movedBase on runner mechanical drift moves the plan of the issue before the inputs are written (WPLR-01), real drift gives no model turn (WPLR-02), a run that lost its claim writes no plan (WPLR-03), a check that does not end in its time limit starts the review as before (WPLR-05), and with the key absent or on session the review starts as before (WPLR-04)', () => {
  it('[WPLR-01] mechanical drift moves the plan, and the inputs of the review hold the moved plan (valid)', async () => {
    const got = await prepared(MECHANICAL, RUNNER);
    expect(got).toMatchObject({ kind: 'ordered', body: MOVED, given: true });
    expect(got.asked).toStrictEqual([got.mainClone]);
    expect(got.report).toContain('- note: moved');
  });

  it('[WPLR-02] real drift gives no model turn (valid)', async () => {
    expect(await prepared(REAL, RUNNER)).toMatchObject({ kind: 'no-model', body: PLAN });
  });

  it('[WPLR-03] a run that lost its claim to another run writes no plan (invalid)', async () => {
    const other = 'octo/mbp/w-8@20261202T100000Z';
    expect(await prepared(MECHANICAL, RUNNER, other)).toMatchObject({ body: PLAN, given: false });
  });

  it('[WPLR-05] a check with no end in 15 s is not checked, and the review starts with the same plan (exceptional)', async () => {
    const got = await prepared(undefined, RUNNER);
    expect(got).toMatchObject({ kind: 'ordered', body: PLAN, given: false, limits: [15_000] });
    expect(got.record).toContain('not checked');
  });

  it('[WPLR-04] with no key, or on session, the plan is not compared again (invalid)', async () => {
    for (const planReview of [undefined, { movedBase: 'session', baseReturns: 2 } as const]) {
      const got = await prepared(REAL, planReview);
      expect(got).toMatchObject({ kind: 'ordered', body: PLAN, asked: [] });
    }
  });
});
