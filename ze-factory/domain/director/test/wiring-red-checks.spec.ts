import { ok } from '@better-effect/core';
import { op, run, settle } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import { serialLock } from '@better-effect/zf-model';
import type { CodeReviewConfig, PullCheck } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import {
  SAMPLE_ISSUE,
  SAMPLE_SHA,
  fakeTracker,
  sampleConfig,
  sampleIssue,
  sampleKnowledge,
  stopper,
} from '@better-effect/zf-testkit';
import { newMemory } from '../src/loop-context.ts';
import type { WiringContext } from '../src/loop-context.ts';
import { prepareContextOf } from '../src/wiring-deps.ts';
import { orderWithRedChecks } from '../src/wiring-red-checks.ts';
import { testDeps, testHeavy } from './support/context.ts';

const LOGIN = 'octo';
const RUN = 55;
const RED: PullCheck = {
  name: 'Tests',
  status: 'failure',
  link: `https://github.com/o/r/actions/runs/${String(RUN)}/job/9`,
  runId: RUN,
};
const GREEN: PullCheck = { ...RED, status: 'success' };

const STEP_MS = 1000;
const TURNS = 200;

interface MainSide {
  readonly mainRed: boolean;
  readonly failed: string;
}

function contextOf(
  check: PullCheck,
  codeReview: CodeReviewConfig | undefined,
  main: MainSide | undefined,
) {
  const base = testDeps({ git: { head: SAMPLE_SHA, remote: { 'origin/main': SAMPLE_SHA } } });
  const tracker = fakeTracker(
    {
      repository: base.plan.repository,
      login: LOGIN,
      issues: [sampleIssue({ number: SAMPLE_ISSUE, labels: ['stage:code-review'] })],
      comments: {
        [SAMPLE_ISSUE]: [
          {
            id: 1,
            url: 'https://github.com/o/r/issues/1#issuecomment-1',
            author: LOGIN,
            trusted: true,
            createdAt: '2026-12-01T00:00:00Z',
            updatedAt: '2026-12-01T00:00:00Z',
            body: `GREEN READY round=1 worker=${LOGIN} model=m sha=${SAMPLE_SHA}`,
          },
        ],
      },
      pulls: [
        {
          number: 7,
          title: 't',
          url: 'https://github.com/o/r/pull/7',
          body: `Closes #${String(SAMPLE_ISSUE)}`,
          draft: false,
          state: 'open',
          mergeable: 'MERGEABLE',
          mergeState: 'clean',
          branch: `issue-${String(SAMPLE_ISSUE)}`,
          headSha: SAMPLE_SHA,
          headRepository: base.plan.repository,
          trusted: true,
          checks: [check],
          reviews: [],
          reviewComments: [],
        },
      ],
    },
    base.clock,
  );
  const exec: Exec = (input) =>
    op('hook-writing-exec')(async (ctx) => {
      const hooks = `${input.cwd ?? ''}/.husky/_`;
      await ctx.use(settle(base.files.runs.write(hooks, 'pre-push', 'hook')));
      return { code: 0, stdout: '', stderr: '' };
    });
  const config = sampleConfig({
    roomPrepareStages: [],
    ...(codeReview === undefined ? {} : { codeReview }),
    ...(main === undefined ? {} : { claimChecks: { mainRed: main.mainRed } }),
  });
  const c: WiringContext = {
    plan: { ...base.plan, config },
    deps: { ...base.deps, exec },
    core: base.core,
    tracker:
      main === undefined
        ? tracker
        : { ...tracker, ghRead: () => async () => Promise.resolve(ok(main.failed)) },
    git: base.git,
    cell: base.cell,
    knowledge: sampleKnowledge({
      markerTexts: new Map([['implementation-ready', '`GREEN READY round=<r> worker=<id>`']]),
    }),
    lock: serialLock(),
    heavy: testHeavy(base),
    memory: newMemory(),
    commonDir: '/clone/.git',
  };
  return { c, base };
}

async function kindOf(
  check: PullCheck,
  codeReview?: CodeReviewConfig,
  onMain?: MainSide,
): Promise<string> {
  const { c, base } = contextOf(check, codeReview, onMain);
  const claimed = sampleClaimed({ issue: SAMPLE_ISSUE, state: 'code-review', pull: 7 });
  const main = { mainSha: SAMPLE_SHA, dirty: [], newerSelf: false };
  const { signal } = stopper();
  const ended: string[] = [];
  const order = orderWithRedChecks(
    c,
    prepareContextOf(c, { claimed, base: main, signal }),
    claimed,
  );
  const work = (async () => {
    try {
      return await run(order);
    } finally {
      ended.push('ended');
    }
  })();
  while (ended.length === 0) {
    for (let turn = 0; turn < TURNS; turn += 1) await Promise.resolve();
    await base.clock.advance(STEP_MS);
  }
  const made = await work;
  if (made.kind !== 'ok') return made.kind;
  const { value } = made;
  if (value.kind === 'no-model') return `no-model ${value.result.summary}`;
  return value.kind === 'ordered' ? `ordered ${value.step}` : value.kind;
}

describe('the order of a code review with red checks: unit tests generated from this BDD description: Given a claimed code review and a PR whose head has one check, When the runner prepares the order, Then a red check gives no model turn with the key codeReview.redChecks on runner (WRDC-01), a green check gives the review as before (WRDC-02), and with the key absent or on session a red check goes to a session as before (WRDC-03), and with claimChecks.mainRed on a check that fails on main too returns no PR, while a check that main passes and the key off return it (WRDC-04)', () => {
  it('[WRDC-01] a red check gives no model turn with the key on runner (valid)', async () => {
    expect(await kindOf(RED, { redChecks: 'runner' })).toBe(
      'no-model no model turn: the runner returned the red checks',
    );
  });

  it('[WRDC-02] a green check goes to the review (valid)', async () => {
    expect(await kindOf(GREEN, { redChecks: 'runner' })).toBe('ordered review-code');
  });

  it('[WRDC-03] with no key, or on session, a red check goes to a session (invalid)', async () => {
    const step = 'ordered return-a-pr-with-a-failed-check';
    expect(await kindOf(RED)).toBe(step);
    expect(await kindOf(RED, { redChecks: 'session' })).toBe(step);
  });

  it('[WRDC-04] a check that fails on main too returns no PR with claimChecks.mainRed on, and any other red check returns it (valid, invalid, exceptional)', async () => {
    const runner: CodeReviewConfig = { redChecks: 'runner' };
    const returned = 'no-model no model turn: the runner returned the red checks';
    const same = await kindOf(RED, runner, { mainRed: true, failed: 'Tests\n' });
    expect(same).toContain('no-model');
    expect(same).not.toBe(returned);
    expect(await kindOf(RED, runner, { mainRed: true, failed: 'Lint\n' })).toBe(returned);
    expect(await kindOf(RED, runner, { mainRed: true, failed: '' })).toBe(returned);
    expect(await kindOf(RED, runner, { mainRed: false, failed: 'Tests\n' })).toBe(returned);
  });
});
