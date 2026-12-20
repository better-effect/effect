import { unreachable } from '@better-effect/core';
import { fakeClock, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { WORK_STATE_NAMES } from '../agent-director/src/constants.ts';
import type { PullCheck, QueueState, TrackerComment } from '../agent-director/src/documents.ts';
import type { WorkState } from '../agent-director/src/model.ts';
import { HOOK_FILE } from '../agent-director/src/prepare.ts';
import { RESULT_SCHEMA } from '../agent-director/src/result-schema.ts';
import type { Marker } from '../agent-director/src/route-facts.ts';
import { parseTransitions } from '../agent-director/src/transition-docs.ts';
import { allowedEffectsOf as transitionEffectsOf } from '../agent-director/src/transition-rows.ts';
import { serialLock } from '../agent-director/src/serial-lock.ts';
import type { Claimed } from '../agent-director/src/claim-types.ts';
import {
  nextFollowUpIndex,
  prepareOrder,
  writeFollowUp,
} from '../agent-director/src/work-order.ts';
import type { PrepareContext, Prepared } from '../agent-director/src/work-order.ts';
import {
  ORDER_RULES,
  READ_ONLY_RULES,
  WRITE_FIRST_RULE,
  READ_ONLY_FIRST_RULE,
} from '../agent-director/src/work-order-text.ts';
import { parseWorkOrder } from '../agent-director/src/work-order-schema.ts';
import { realTables } from './support/agent-director/real-tables.ts';
import { fakeGit } from './support/agent-director/fake-git.ts';
import type { FakeGit } from './support/agent-director/fake-git.ts';
import { fakeTracker } from './support/agent-director/fake-tracker.ts';
import type { FakeTracker } from './support/agent-director/fake-tracker.ts';
import {
  sampleClaimed,
  sampleIssue,
  SAMPLE_RUN_DIR,
  SAMPLE_REPOSITORY,
  SAMPLE_SHA,
  SAMPLE_TIME,
} from './support/agent-director/fixtures.ts';
import {
  check,
  comment,
  HEAD,
  MARKER_TEXTS,
  pullOf,
  valueOf,
} from './support/agent-director/route-fixtures.ts';
import {
  memoryFolder,
  recorded,
  scriptedExec,
  stopper,
} from './support/agent-director/run-folder-fake.ts';
import type {
  MemoryFolder,
  ScriptedExec,
  Stopper,
} from './support/agent-director/run-folder-fake.ts';

const APPROVED = (sha: string, stage: string): string =>
  `VERDICT: APPROVED\nROUND: 1\nstage=${stage} reviewer=octo sha=${sha}`;
const PLAN_OK = [
  comment(1, 'PLAN READY round=1 planner=a', 1),
  comment(2, APPROVED('-', 'plan-review'), 2),
];
const READY = (key: string): TrackerComment => comment(1, key, 1);
const PULL = 41;
const ISSUE = 12;
const FROZEN = [comment(3, 'RED READY round=1 worker=a sha=abc1234', 3)];

interface Seed {
  readonly state: WorkState;
  readonly comments?: readonly TrackerComment[];
  readonly pullComments?: readonly TrackerComment[];
  readonly pull?: ReturnType<typeof pullOf>;
  readonly issueState?: 'open' | 'closed';
  readonly queue?: QueueState;
  readonly statuses?: readonly PullCheck[];
  readonly remote?: boolean;
  readonly claimed?: Partial<Claimed>;
}

interface Bed {
  readonly context: PrepareContext;
  readonly tracker: FakeTracker;
  readonly git: FakeGit;
  readonly exec: ScriptedExec;
  readonly files: MemoryFolder;
  readonly claimed: Claimed;
  readonly records: string[];
  readonly controller: Stopper;
}

const REVIEW_COMMENTS: Readonly<Record<string, readonly TrackerComment[]>> = {
  plan: [],
  'plan-review': [READY('PLAN READY round=1 planner=a')],
  red: PLAN_OK,
  'red-review': [READY('RED READY round=1 worker=a sha=abc1234')],
  green: [],
  'code-review': [READY('GREEN READY round=1 worker=a sha=cccc')],
  merge: [READY('GREEN READY round=1 worker=a sha=cccc')],
  decide: [],
};

const NO_PULL_STATES: readonly WorkState[] = Object.freeze([
  'plan',
  'plan-review',
  'decide',
  'red',
]);

function trackerOf(seed: Seed, needsPull: boolean): FakeTracker {
  const pull = seed.pull ?? pullOf({ number: PULL, branch: 'issue-12' });
  const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
  return fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: [
        sampleIssue({
          number: ISSUE,
          labels: [`stage:${seed.state}`],
          state: seed.issueState ?? 'open',
        }),
      ],
      pulls: needsPull ? [{ ...pull, reviewComments: [...(seed.pullComments ?? [])] }] : [],
      comments: { [ISSUE]: [...(seed.comments ?? REVIEW_COMMENTS[seed.state] ?? [])] },
      queues: seed.queue === undefined ? {} : { [PULL]: seed.queue },
      commitStatuses: { [PULL]: seed.statuses ?? [] },
    },
    clock,
  );
}

function hookingExec(files: MemoryFolder): ScriptedExec {
  return scriptedExec(
    {},
    {
      onCall: (input) => {
        if (input.args.join(' ') === 'run prepare') {
          files.texts.set(`${input.cwd ?? ''}/${HOOK_FILE}`, 'hook');
        }
      },
    },
  );
}

function bed(seed: Seed, given?: ScriptedExec): Bed {
  const needsPull = !NO_PULL_STATES.includes(seed.state);
  const tracker = trackerOf(seed, needsPull);
  const git = fakeGit({
    head: HEAD,
    remote: seed.remote === true ? { 'issue-12': SAMPLE_SHA } : {},
  });
  const files = memoryFolder({ [`${SAMPLE_RUN_DIR}/result.json`]: 'old' });
  const exec = given ?? hookingExec(files);
  const records: string[] = [];
  const controller = stopper();
  const claimed = sampleClaimed({
    state: seed.state,
    issue: ISSUE,
    pull: needsPull ? PULL : undefined,
    ...seed.claimed,
  });
  const context: PrepareContext = {
    tracker,
    git,
    exec,
    files,
    layout: { folder: 'ai-sdlc', entry: 'AGENTS.md' },
    repository: SAMPLE_REPOSITORY,
    mainClone: '/main',
    worktreesFolder: '.worktrees',
    nxCacheFolder: '.nx/cache',
    questionQueue: 730,
    base: { mainSha: 'f'.repeat(40), dirty: [], newerSelf: false },
    markerTexts: MARKER_TEXTS,
    rows: [
      { key: 'r1', file: 'f', from: [seed.state], to: 'closed', event: undefined },
      { key: 'r2', file: 'f', from: [seed.state], to: 'plan-review', event: undefined },
    ],
    slot: { agentId: 'octo/mbp/mbp-worker-1', model: 'claude-sonnet-5-5', vendor: 'claude' },
    lock: serialLock(),
    signal: controller.signal,
    now: () => SAMPLE_TIME,
    record: (patch) => {
      records.push(patch.worktree.name);
      return recorded();
    },
  };
  return { context, tracker, git, exec, files, claimed, records, controller };
}

async function prepare(
  seed: Seed,
  exec?: ScriptedExec,
): Promise<{ readonly b: Bed; readonly out: Prepared }> {
  const b = bed(seed, exec);
  return { b, out: valueOf(await run(prepareOrder(b.context, b.claimed))) };
}

const METHODS = (b: Bed): string[] => b.git.calls.map((call) => call.method);
const ORDER_FILE = `${SAMPLE_RUN_DIR}/work-order.json`;

describe('work-order: unit tests generated from this BDD description: Given a claimed item of one of the eight states and fakes for the tracker, git, exec and the run folder, When prepareOrder runs, Then the worktree is made and marked, the five commands run, the inputs and the order are written and the order passes the schema, a line with no model work returns its result with no worktree and no file, the rules of a read-only order and of a write order differ in rule 1, a failure keeps what was made, and a follow-up moves the old result aside', () => {
  it('[ADWO-01] red with no branch: a new branch from origin/main, marked, five commands, the red route', async () => {
    const { b, out } = await prepare({ state: 'red' });
    expect(b.git.calls.find((call) => call.method === 'addWorktree')?.args).toStrictEqual([
      {
        kind: 'new-branch',
        path: '/main/.worktrees/red-12',
        branch: 'issue-12',
        base: 'origin/main',
      },
    ]);
    expect(METHODS(b)).toContain('markWorktree');
    expect(b.exec.calls).toHaveLength(5);
    expect(b.records).toStrictEqual(['red-12']);
    expect(out.kind === 'ordered' ? [out.step, out.order.entry] : []).toStrictEqual([
      'in-red',
      {
        kind: 'route',
        path: 'ai-sdlc/routes/in-red.md',
        line: 'by-state: When the issue is in red',
      },
    ]);
  });

  it('[ADWO-02] code review with green checks and no verdict: detached at the pull head after a fetch of the pull ref, the review file, the diff listed', async () => {
    const { b, out } = await prepare({
      state: 'code-review',
      remote: true,
      pull: pullOf({ number: PULL, checks: [check('lint', 'success')] }),
    });
    expect(b.git.calls.find((call) => call.method === 'addWorktree')?.args).toStrictEqual([
      { kind: 'detached', path: '/main/.worktrees/code-review-12', commitish: HEAD },
    ]);
    expect(
      b.git.calls.filter((call) => call.method === 'fetch').map((call) => call.args),
    ).toContainEqual(['pull/41/head']);
    expect(out.kind === 'ordered' ? out.order.entry.path : '').toBe(
      'ai-sdlc/responsibilities/code-review/review-code.md',
    );
    expect(out.kind === 'ordered' ? out.order.inputs.map((input) => input.name) : []).toContain(
      'diff.patch',
    );
  });

  it('[ADWO-28] a review state whose branch is not on origin (a fork or a deleted branch) is still detached at the pull head, never at origin/main', async () => {
    for (const state of ['red-review', 'code-review'] as const) {
      const { b, out } = await prepare({
        state,
        remote: false,
        pull: pullOf({ number: PULL, checks: [check('lint', 'success')] }),
      });
      const add = b.git.calls.find((call) => call.method === 'addWorktree')?.args[0];
      expect(add).toStrictEqual({
        kind: 'detached',
        path: `/main/.worktrees/${state}-12`,
        commitish: HEAD,
      });
      expect(out.kind === 'ordered' ? out.order.worktree?.baseSha : '').toBe(HEAD);
    }
  });

  it('[ADWO-29] code review of an approved head: the review/verdict commit status is read, so the approve responsibility is the entry, and with no status the review responsibility', async () => {
    const approved = [comment(3, APPROVED(HEAD, 'code-review'), 3)];
    const base = {
      state: 'code-review',
      remote: true,
      pullComments: approved,
    } as const;
    const withStatus = await prepare({
      ...base,
      statuses: [check('review/verdict', 'success')],
    });
    const without = await prepare(base);
    expect(withStatus.out.kind === 'ordered' ? withStatus.out.order.entry.path : '').toBe(
      'ai-sdlc/responsibilities/code-review/approve-code.md',
    );
    expect(without.out.kind === 'ordered' ? without.out.order.entry.path : '').toBe(
      'ai-sdlc/responsibilities/code-review/review-code.md',
    );
  });

  it('[ADWO-30] a stale check is a failed check, and an unknown check word is read as pending and named in the note of the order', async () => {
    const stale = await prepare({
      state: 'code-review',
      remote: true,
      pull: pullOf({ number: PULL, checks: [check('lint', 'stale')] }),
    });
    expect(stale.out.kind === 'ordered' ? stale.out.order.facts.failedChecks : []).toStrictEqual([
      'lint',
    ]);
    const waiting = await prepare({
      state: 'code-review',
      remote: true,
      pull: pullOf({ number: PULL, checks: [check('lint', 'brand-new')] }),
    });
    expect(waiting.out.kind === 'no-model' ? waiting.out.result.summary : '').toContain(
      'brand-new',
    );
    const working = await prepare({
      state: 'green',
      remote: true,
      pull: pullOf({ number: PULL, checks: [check('lint', 'brand-new')] }),
    });
    expect(working.out.kind === 'ordered' ? working.out.note : '').toContain('brand-new');
    expect(working.out.kind === 'ordered' ? working.out.order.facts.runningChecks : 0).toBe(1);
  });

  it('[ADWO-03] plan: no run worktree, a scratch worktree for the measurements, the plan route, and the newest marker is no claim, released or trace', async () => {
    const claim = comment(5, 'CLAIM stage=plan worker=a', 5);
    const { b, out } = await prepare({
      state: 'plan',
      comments: [READY('PLAN READY round=1 planner=a'), claim],
    });
    expect(
      b.git.calls.filter((call) => call.method === 'addWorktree').map((call) => call.args),
    ).toStrictEqual([
      [
        {
          kind: 'detached',
          path: '/main/.worktrees/scratch/octo-mbp-mbp-worker-1@20261218T100000Z/plan-12-scratch',
          commitish: 'origin/main',
        },
      ],
    ]);
    expect(
      out.kind === 'ordered'
        ? [out.order.entry.path, out.order.facts.newestMarker?.key, out.order.worktree]
        : [],
    ).toStrictEqual(['ai-sdlc/routes/in-plan.md', 'plan-ready', null]);
  });

  for (const [at, state] of WORK_STATE_NAMES.entries()) {
    it(`[ADWO-${String(at + 4).padStart(2, '0')}] ${state}: the written work-order.json parses with the schema`, async () => {
      const seed: Seed =
        state === 'merge'
          ? { state, pullComments: [comment(2, APPROVED(HEAD, 'code-review'), 2)] }
          : { state, remote: true };
      const { b, out } = await prepare(seed);
      expect(out.kind).toBe('ordered');
      expect(parseWorkOrder(b.files.texts.get(ORDER_FILE) ?? '')).toBeDefined();
    });
  }

  it('[ADWO-12] work-order.md holds each rule, result.schema.json is the result schema and the old result is gone', async () => {
    const { b } = await prepare({ state: 'red' });
    const text = b.files.texts.get(`${SAMPLE_RUN_DIR}/work-order.md`) ?? '';
    for (const rule of ORDER_RULES) expect(text).toContain(rule);
    expect(
      JSON.parse(b.files.texts.get(`${SAMPLE_RUN_DIR}/result.schema.json`) ?? ''),
    ).toStrictEqual(structuredClone(RESULT_SCHEMA));
    expect(b.files.texts.has(`${SAMPLE_RUN_DIR}/result.json`)).toBe(false);
  });

  it('[ADWO-13] green may push and decide may not', async () => {
    const green = await prepare({ state: 'green' });
    expect(green.out.kind === 'ordered' ? green.out.order.allowedEffects : []).toContain('push');
    const decide = await prepare({ state: 'decide' });
    expect(
      decide.out.kind === 'ordered' ? decide.out.order.allowedEffects : ['push'],
    ).not.toContain('push');
  });

  it('[ADWO-14] a follow-up with result.json and work-order-2.md: work-order-3.md and result-2.json', async () => {
    const { b, out } = await prepare({ state: 'plan' });
    if (out.kind !== 'ordered') return unreachable('not ordered');
    b.files.texts.set(`${SAMPLE_RUN_DIR}/work-order-2.md`, 'x');
    b.files.texts.set(`${SAMPLE_RUN_DIR}/result.json`, '{"runId":"r"}');
    const written = valueOf(
      await run(
        writeFollowUp(b.files, out.order, { kind: 'gate', gate: 'lint', log: 'l', round: 1 }),
      ),
    );
    expect(written).toStrictEqual({ k: 3, path: `${SAMPLE_RUN_DIR}/work-order-3.md` });
    expect(b.files.texts.get(`${SAMPLE_RUN_DIR}/result-2.json`)).toBe('{"runId":"r"}');
    expect(b.files.texts.has(`${SAMPLE_RUN_DIR}/result.json`)).toBe(false);
    expect(nextFollowUpIndex([])).toBe(2);
    expect(nextFollowUpIndex(['work-order.md', 'work-order-4.md', 'work-order-x.md'])).toBe(5);
  });

  it('[ADWO-15] a review state takes the independence of the hand-over and green has none', async () => {
    const review = await prepare({
      state: 'red-review',
      remote: true,
      claimed: { independence: 'same-vendor' },
    });
    expect(review.out.kind === 'ordered' ? review.out.order.facts.independence : '').toBe(
      'same-vendor',
    );
    const green = await prepare({ state: 'green', claimed: { independence: 'granted' } });
    expect(green.out.kind === 'ordered' ? green.out.order.facts.independence : '').toBeNull();
  });

  it('[ADWO-16] a check that still runs: no model, waiting, no worktree and an empty run folder', async () => {
    const { b, out } = await prepare({
      state: 'code-review',
      pull: pullOf({ number: PULL, checks: [check('test', 'in_progress')] }),
    });
    expect(out.kind === 'no-model' ? out.result.releaseReason : '').toBe('waiting');
    expect(METHODS(b)).not.toContain('addWorktree');
    expect([...b.files.texts.keys()].filter((key) => key.includes('inputs'))).toStrictEqual([]);
  });

  it('[ADWO-17] merge queued on the approved head waits, and a merged pull of a closed issue is done', async () => {
    const approved = [comment(2, APPROVED(HEAD, 'code-review'), 2)];
    const queued = await prepare({
      state: 'merge',
      pullComments: approved,
      queue: { state: 'OPEN', headSha: HEAD, entry: 'queued', events: [] },
    });
    expect(queued.out.kind === 'no-model' ? queued.out.result.releaseReason : '').toBe('waiting');
    const merged = await prepare({
      state: 'merge',
      pullComments: approved,
      issueState: 'closed',
      queue: { state: 'MERGED', headSha: HEAD, entry: null, events: [] },
    });
    expect(
      merged.out.kind === 'no-model'
        ? [merged.out.result.outcome, merged.out.result.releaseReason]
        : [],
    ).toStrictEqual(['completed', 'done']);
  });

  it('[ADWO-18] decide: no comment file and the newest marker has an empty first line', async () => {
    const { out } = await prepare({
      state: 'decide',
      comments: [
        comment(1, 'PICK option=b vendor=codex', 1),
        comment(2, 'QUESTIONS aside', 2),
        comment(3, 'DECIDED BY MODELS', 3),
      ],
    });
    expect(out.kind).toBe('no-model');
    const open = await prepare({
      state: 'decide',
      comments: [comment(1, 'PICK option=b vendor=codex', 1)],
    });
    expect(
      open.out.kind === 'ordered' ? open.out.order.inputs.map((input) => input.name) : [],
    ).toStrictEqual(['issue.md', 'dependencies.json', 'next-question.json', 'transitions.md']);
    expect(open.out.kind === 'ordered' ? open.out.order.facts.newestMarker?.firstLine : 'x').toBe(
      '',
    );
  });

  it('[ADWO-19] install fails twice: prepare-failed with the record and no removeWorktree', async () => {
    const exec = scriptedExec({ 'pnpm install --frozen-lockfile --prefer-offline': [1, 1] });
    const { b, out } = await prepare({ state: 'red' }, exec);
    expect(out.kind === 'failed' ? [out.cause, out.worktree?.name] : []).toStrictEqual([
      'prepare-failed: pnpm install --frozen-lockfile --prefer-offline',
      'red-12',
    ]);
    expect(METHODS(b)).not.toContain('removeWorktree');
  });

  it('[ADWO-20] a pull read that fails: snapshot-unreadable and no addWorktree', async () => {
    const b = bed({ state: 'code-review' });
    b.tracker.failNext('pull', 'outage');
    const out = valueOf(await run(prepareOrder(b.context, b.claimed)));
    expect(out.kind === 'failed' ? [out.cause, out.detail] : []).toStrictEqual([
      'snapshot-unreadable',
      'pull: outage',
    ]);
    expect(METHODS(b)).not.toContain('addWorktree');
  });

  it('[ADWO-21] an abort in the build: stopped and no work-order.json', async () => {
    const b = bed({ state: 'red' });
    const exec = scriptedExec(
      {},
      {
        onCall: (_input, index) => {
          if (index === 1) b.controller.abort();
        },
      },
    );
    const out = valueOf(await run(prepareOrder({ ...b.context, exec }, b.claimed)));
    expect(out.kind).toBe('stopped');
    expect(b.files.texts.has(ORDER_FILE)).toBe(false);
    expect(exec.calls.every((call) => call.abort === b.controller.signal)).toBe(true);
  });

  it('[ADWO-22] a dirty main clone: the order holds the old main sha', async () => {
    const { out } = await prepare({ state: 'plan' });
    expect(out.kind === 'ordered' ? out.order.mainSha : '').toBe('f'.repeat(40));
  });

  it('[ADWO-23] a failed add of the worktree: worktree-add-failed with the git text and no record', async () => {
    const b = bed({ state: 'red' });
    b.git.failNext('addWorktree', 'fatal: already checked out');
    const out = valueOf(await run(prepareOrder(b.context, b.claimed)));
    expect(out.kind === 'failed' ? [out.cause, out.detail, out.worktree] : []).toStrictEqual([
      'worktree-add-failed',
      'fatal: already checked out',
      undefined,
    ]);
  });

  it('[ADWO-24] a write of the order that fails: run-folder-unwritable and the worktree record', async () => {
    const b = bed({ state: 'plan' });
    b.files.failNext('writeText');
    const out = valueOf(await run(prepareOrder(b.context, b.claimed)));
    expect(out.kind === 'failed' ? out.cause : '').toBe('run-folder-unwritable');
  });

  it('[ADWO-25] allowedEffects of the order are the list of the transition rows, built from the real tables, for every state', async () => {
    const real = parseTransitions(
      realTables().map((text, index) => ({ file: `table-${String(index)}`, text })),
    ).rows;
    for (const state of WORK_STATE_NAMES) {
      const b = bed({ state, remote: true });
      const out = valueOf(await run(prepareOrder({ ...b.context, rows: real }, b.claimed)));
      expect(out.kind === 'ordered' ? out.order.allowedEffects : []).toStrictEqual(
        transitionEffectsOf(state),
      );
    }
  });

  it('[ADWO-27] the effects that the responsibility steps need are allowed: rerun-verdict in code review, close-issue in plan review, open-pr in green, swap-state-label in decide', async () => {
    const real = parseTransitions(
      realTables().map((text, index) => ({ file: `table-${String(index)}`, text })),
    ).rows;
    const needs: readonly (readonly [WorkState, string])[] = [
      ['code-review', 'rerun-verdict'],
      ['plan-review', 'close-issue'],
      ['green', 'open-pr'],
      ['decide', 'swap-state-label'],
    ];
    for (const [state, kind] of needs) {
      const b = bed({ state, remote: true });
      const out = valueOf(await run(prepareOrder({ ...b.context, rows: real }, b.claimed)));
      expect(out.kind === 'ordered' ? out.order.allowedEffects : []).toContain(kind);
    }
  });

  it('[ADWO-26] markers of a pull body: the frozen commit reaches the facts when an approving test verdict reviewed it', async () => {
    const { out } = await prepare({
      state: 'green',
      comments: FROZEN,
      pullComments: [comment(4, APPROVED('abc1234', 'red-review'), 4)],
      pull: pullOf({ number: PULL, body: 'RED-SHA: abc1234' }),
    });
    expect(out.kind === 'ordered' ? out.order.facts.frozenSha : '').toBe('abc1234');
  });

  it('[ADWO-31] the rules follow the kind of the order: a read-only plan order and a plan-review order get the read-only first rule, a red order with a worktree gets the work-in-the-worktree rule', async () => {
    const rulesOf = async (state: WorkState): Promise<readonly string[]> => {
      const { out } = await prepare({ state });
      return out.kind === 'ordered' ? out.order.rules : [];
    };
    expect(await rulesOf('plan')).toStrictEqual(READ_ONLY_RULES);
    expect(await rulesOf('plan-review')).toStrictEqual(READ_ONLY_RULES);
    expect(await rulesOf('red')).toStrictEqual(ORDER_RULES);
    const { b } = await prepare({ state: 'plan' });
    const text = b.files.texts.get(`${SAMPLE_RUN_DIR}/work-order.md`) ?? '';
    expect(text.split('\n')).toContain(`1. ${READ_ONLY_FIRST_RULE}`);
    expect(text).not.toContain(WRITE_FIRST_RULE);
  });
});

export type { Marker };
