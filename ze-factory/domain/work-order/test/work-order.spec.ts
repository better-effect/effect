import { unreachable } from '@better-effect/core';
import { fakeClock, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import {
  WORK_STATE_NAMES,
  attemptGit,
  opMeter,
  serialLock,
  valueOp,
} from '@better-effect/zf-model';
import type { ExecError, FailureClass } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import type { PullCheck, QueueState, TrackerComment, WorkState } from '@better-effect/zf-model';
import { HOOK_FILE } from '@better-effect/zf-worktrees';
import type {
  AdoptAsk,
  AheadTaken,
  PoolNote,
  RunStanding,
  TakeRoom,
} from '@better-effect/zf-worktrees';
import { RESULT_SCHEMA } from '../src/result-schema.ts';
import type { Marker } from '@better-effect/zf-process-rules';
import {
  parseTransitions,
  allowedEffectsOf as transitionEffectsOf,
} from '@better-effect/zf-process-rules';
import type { Claimed } from '@better-effect/zf-claims';
import { PACK_PROBLEM } from '../src/order-pack.ts';
import { prepareOrder } from '../src/work-order.ts';
import { nextFollowUpIndex, writeFollowUp } from '../src/order-write.ts';
import type { PrepareContext, Prepared } from '../src/work-order.ts';
import {
  CODE_FIRST_RULE,
  orderRulesOf,
  WRITE_FIRST_RULE,
  READ_ONLY_FIRST_RULE,
} from '../src/order-rules.ts';
import { parseWorkOrder } from '../src/work-order-schema.ts';
import {
  realTables,
  fakeGit,
  fakeLog,
  fakeTracker,
  sampleIssue,
  SAMPLE_RUN_DIR,
  SAMPLE_REPOSITORY,
  SAMPLE_SHA,
  SAMPLE_TIME,
  scriptedExec,
  stopper,
} from '@better-effect/zf-testkit';
import type {
  FakeGit,
  FakeLog,
  FakeTracker,
  ScriptedExec,
  Stopper,
} from '@better-effect/zf-testkit';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import {
  check,
  comment,
  HEAD,
  MARKER_TEXTS,
  pullOf as processPullOf,
  stampOf,
  valueOf,
} from '@better-effect/zf-process-rules/testkit';
import { memoryFolder, recorded } from '@better-effect/zf-state/testkit';
import type { MemoryFolder } from '@better-effect/zf-state/testkit';

const PACK_DOCS = {
  '/main/ai-sdlc/routes/in-red.md': '# Red\n\n<do>\n\n- Write the tests.\n\n</do>\n',
  '/main/ai-sdlc/common-knowledge/team-tools/work-order.md': '## The blocked cases\n\n- A case.\n',
};
const HOST_RULE = 'Do not touch a terminal of the session host that you did not open.';
const RED_WORKTREE = '/main/.worktrees/red-12';
const ORDER_RULES = orderRulesOf(RED_WORKTREE, [HOST_RULE], 'write', true);
const READ_ONLY_RULES = orderRulesOf(null, [HOST_RULE]);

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
  readonly git?: Parameters<typeof fakeGit>[0];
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
  readonly log: FakeLog;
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

function pullOf(patch: Parameters<typeof processPullOf>[0]): ReturnType<typeof processPullOf> {
  return { ...processPullOf(patch), headRepository: SAMPLE_REPOSITORY, ...patch };
}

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

const ended = (): Op<RunStanding> => op('ended')(async () => Promise.resolve<RunStanding>('ended'));

function bed(seed: Seed, given?: ScriptedExec): Bed {
  const needsPull = !NO_PULL_STATES.includes(seed.state);
  const tracker = trackerOf(seed, needsPull);
  const git = fakeGit({
    head: HEAD,
    remote: { 'origin/main': HEAD, ...(seed.remote === true ? { 'issue-12': SAMPLE_SHA } : {}) },
    ...seed.git,
  });
  const log = fakeLog();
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
    builtFiles: [],
    questionQueue: 730,
    hostRules: [HOST_RULE],
    base: { mainSha: 'f'.repeat(40), dirty: [], newerSelf: false },
    markerTexts: MARKER_TEXTS,
    rows: [
      { key: 'r1', file: 'f', from: [seed.state], to: 'closed', event: undefined },
      { key: 'r2', file: 'f', from: [seed.state], to: 'plan-review', event: undefined },
    ],
    slot: { agentId: 'octo/mbp/mbp-worker-1', model: 'claude-sonnet-5-5', vendor: 'claude' },
    lock: serialLock(),
    instance: 'inst-a',
    standing: () => ended(),
    log,
    signal: controller.signal,
    now: () => SAMPLE_TIME,
    record: (patch) => {
      records.push(patch.worktree.name);
      return recorded();
    },
  };
  return { context, tracker, git, exec, files, claimed, records, controller, log };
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

describe('work-order: unit tests generated from this BDD description: Given a claimed item of one of the eight states and fakes for the tracker, git, exec and the run folder, When prepareOrder runs, Then the worktree is made and marked, the four commands run, the inputs and the order are written and the order passes the schema, a line with no model work returns its result with no worktree and no file, the rules of a read-only order and of a write order differ in rule 1, a failure keeps what was made, and a follow-up moves the old result aside', () => {
  it('[ADWO-01] red with no branch: a new branch from origin/main, marked, four commands, the red route', async () => {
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
    expect(out.kind === 'ordered' ? out.order.originMain : '').toMatch(/^[0-9a-f]{40}$/u);
    expect(b.exec.calls).toHaveLength(4);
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

  it('[ADWO-118] [regression] prepareOrder for every state never copies content from an earlier run folder', async () => {
    const secret = 'fixture-secret-from-an-earlier-run';
    const earlierRunDir = `${SAMPLE_RUN_DIR}-earlier`;
    const states: readonly WorkState[] = ['plan', 'red', 'red-review', 'green', 'code-review'];

    for (const state of states) {
      const b = bed({ state, remote: true });
      for (const name of ['result.json', 'work-order.md', 'trace.md', 'inputs/issue.md']) {
        b.files.texts.set(`${earlierRunDir}/${name}`, secret);
      }

      const out = valueOf(await run(prepareOrder(b.context, b.claimed)));
      expect(out.kind).toBe('ordered');
      if (out.kind !== 'ordered') return unreachable('not ordered');

      expect(b.files.calls.filter((call) => call.includes(earlierRunDir))).toStrictEqual([]);
      expect(
        [...b.files.texts]
          .filter(([path]) => path.startsWith(`${SAMPLE_RUN_DIR}/`))
          .some(([, text]) => text.includes(secret)),
      ).toBe(false);
      expect(b.files.calls.filter((call) => call.startsWith('writeText ')).length).toBeGreaterThan(
        5,
      );
      expect(out.order.inputs.every((input) => input.path.startsWith(`${SAMPLE_RUN_DIR}/`))).toBe(
        true,
      );
    }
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
          path: '/main/.worktrees/scratch/slot-mbp-worker-1/room',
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
        writeFollowUp(b.files, out.order, {
          kind: 'gate',
          gate: 'lint',
          round: 1,
          findings: [],
          effectsDone: 0,
        }),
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

  it('[ADWO-19] install fails three times: prepare-failed with the record and no removeWorktree', async () => {
    const exec = scriptedExec({ 'pnpm install --frozen-lockfile --prefer-offline': [1, 1, 1] });
    const { b, out } = await prepare({ state: 'red' }, exec);
    expect(out.kind === 'failed' ? [out.cause, out.worktree?.name] : []).toStrictEqual([
      'prepare-failed: pnpm install --frozen-lockfile --prefer-offline',
      'red-12',
    ]);
    expect(METHODS(b)).not.toContain('removeWorktree');
  });

  it('[ADWO-19B] a build of the prepare that fails on a file of the branch gives the order with the fault as its first input and no prepare-failed, and a fault on no file of the branch still fails (valid, invalid)', async () => {
    const build = 'pnpm nx run-many -t build -p lint,core';
    const line =
      'test/guards.spec.ts(12,7): error TS2353: Object literal may only specify known properties';
    const holder: { files?: MemoryFolder } = {};
    const exec = async (changed: string): Promise<{ readonly b: Bed; readonly out: Prepared }> => {
      const given = scriptedExec(
        { [build]: [1, 1, 1] },
        {
          stdout: { [build]: line },
          onCall: (input) => {
            if (input.args.join(' ') === 'run prepare') {
              holder.files?.texts.set(`${input.cwd ?? ''}/${HOOK_FILE}`, 'hook');
            }
          },
        },
      );
      const b = bed({ state: 'red', git: { diff: `${changed}\n` } }, given);
      holder.files = b.files;
      return { b, out: valueOf(await run(prepareOrder(b.context, b.claimed))) };
    };
    const own = await exec('packages/kernel/test/guards.spec.ts');
    expect(own.out.kind).toBe('ordered');
    const names = own.out.kind === 'ordered' ? own.out.order.inputs.map((input) => input.name) : [];
    expect(names[0]).toBe('prepare-failed.md');
    const text = own.b.files.texts.get(`${SAMPLE_RUN_DIR}/inputs/prepare-failed.md`) ?? '';
    expect(text).toContain('# The prepare failed on your branch: fix it');
    expect(text).toContain(line);
    const other = await exec('packages/other/src/a.ts');
    expect(other.out.kind === 'failed' ? other.out.cause : '').toBe(`prepare-failed: ${build}`);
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

  it('[ADWO-20B] a pull read that the tracker limit refuses: rate-limited with the read in the detail and no addWorktree (exceptional)', async () => {
    const b = bed({ state: 'code-review' });
    b.tracker.failNext('pull', 'rate-limited');
    const out = valueOf(await run(prepareOrder(b.context, b.claimed)));
    expect(out.kind === 'failed' ? [out.cause, out.detail] : []).toStrictEqual([
      'rate-limited',
      'pull: rate-limited',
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

  it('[ADWO-31] the rules follow the kind of the order: a read-only plan order and a plan-review order get the read-only first rule, a red or green order with a worktree gets the edit-the-worktree rule', async () => {
    const rulesOf = async (state: WorkState): Promise<readonly string[]> => {
      const { out } = await prepare({ state });
      return out.kind === 'ordered' ? out.order.rules : [];
    };
    expect(await rulesOf('plan')).toStrictEqual(READ_ONLY_RULES);
    expect(await rulesOf('plan-review')).toStrictEqual(READ_ONLY_RULES);
    expect(await rulesOf('red')).toStrictEqual(ORDER_RULES);
    expect((await rulesOf('green'))[0]).toBe(CODE_FIRST_RULE);
    expect((await rulesOf('red'))[0]).toBe(CODE_FIRST_RULE);
    const { b } = await prepare({ state: 'plan' });
    const text = b.files.texts.get(`${SAMPLE_RUN_DIR}/work-order.md`) ?? '';
    expect(text.split('\n')).toContain(`1. ${READ_ONLY_FIRST_RULE}`);
    expect(text).not.toContain(WRITE_FIRST_RULE);
  });
});

const LEFTOVER = '/main/.worktrees/red-12';
const LEFTOVER_RUN = 'octo/mbp/mbp-worker-1@20261217T090000Z';
const INPUT_FILE = `${SAMPLE_RUN_DIR}/inputs/resumed-worktree.md`;

function leftoverGit(patch: {
  readonly mark: string | undefined;
  readonly commits: number;
}): Parameters<typeof fakeGit>[0] {
  return {
    worktrees: [{ path: LEFTOVER, head: 'c'.repeat(40), branch: 'issue-12' }],
    ...(patch.mark === undefined
      ? {}
      : { marks: { [LEFTOVER]: patch.mark }, instances: { [LEFTOVER]: 'inst-a' } }),
    heads: { [LEFTOVER]: 'c'.repeat(40) },
    statuses: { [LEFTOVER]: [] },
    ranges: { [`${LEFTOVER} origin/main..HEAD`]: patch.commits },
    logs: { [LEFTOVER]: ['abc1230 the earlier test'] },
  };
}

describe('work-order leftover worktree: unit tests generated from this BDD description: Given a worktree that an earlier run of this runner left for the same item and state, When prepareOrder runs, Then a leftover with work is reused and the order and an input file tell the worker that it holds work of an earlier run, a leftover with no work is removed and logged and the worktree is made fresh with the base name, a worktree of another person is left alone, and a git error while it is inspected gives a fresh worktree with the next suffix', () => {
  it('[ADWO-70] a leftover with a commit is reused: no add, the four commands run in it, the input file comes first, and the order text tells the worker to continue (valid)', async () => {
    const { b, out } = await prepare({
      state: 'red',
      git: leftoverGit({ mark: LEFTOVER_RUN, commits: 1 }),
    });
    expect(METHODS(b)).not.toContain('addWorktree');
    expect(METHODS(b)).not.toContain('removeWorktree');
    expect(b.records).toStrictEqual(['red-12']);
    expect(b.exec.calls).toHaveLength(4);
    expect(b.exec.calls.every((call) => call.cwd === LEFTOVER)).toBe(true);
    expect(out.kind === 'ordered' ? out.order.inputs[0]?.name : '').toBe('resumed-worktree.md');
    expect(out.kind === 'ordered' ? out.order.worktree?.path : '').toBe(LEFTOVER);
    expect(out.kind === 'ordered' ? out.note : '').toContain(LEFTOVER_RUN);
    const input = b.files.texts.get(INPUT_FILE) ?? '';
    expect(input).toContain(`- Head: \`${'c'.repeat(40)}\``);
    expect(input).toContain('abc1230 the earlier test');
    const text = b.files.texts.get(`${SAMPLE_RUN_DIR}/work-order.md`) ?? '';
    expect(text).toContain(
      `The worktree holds work of an earlier run that did not finish. Read \`${INPUT_FILE}\` first.`,
    );
  });

  it('[ADWO-95] the order copies the steps of its entry file and lists their digests, and an order whose files are missing names the entry and logs the problem (valid, invalid)', async () => {
    const b = bed({ state: 'red' });
    for (const [name, text] of Object.entries(PACK_DOCS)) b.files.texts.set(name, text);
    const out = valueOf(await run(prepareOrder(b.context, b.claimed)));
    const text = b.files.texts.get(`${SAMPLE_RUN_DIR}/work-order.md`) ?? '';
    expect(text).toContain('### `ai-sdlc/routes/in-red.md`\n\nDo:\n- Write the tests.');
    expect(text).not.toContain('and follow it from there');
    expect(
      out.kind === 'ordered' ? out.order.pack?.map((source) => source.path) : [],
    ).toStrictEqual([
      'ai-sdlc/routes/in-red.md',
      'ai-sdlc/common-knowledge/team-tools/work-order.md',
    ]);
    expect(b.log.events.map((event) => event.event)).not.toContain(PACK_PROBLEM);
    const none = await prepare({ state: 'red' });
    expect(none.out.kind === 'ordered' ? none.out.order.pack : []).toBeUndefined();
    expect(none.b.files.texts.get(`${SAMPLE_RUN_DIR}/work-order.md`)).toContain(
      'and follow it from there',
    );
    const problem = none.b.log.events.find((event) => event.event === PACK_PROBLEM);
    expect(JSON.stringify(problem)).toContain('ai-sdlc/routes/in-red.md: the file is missing');
  });

  it('[ADWO-71] a leftover with no work is removed and logged, and the worktree is made fresh with the base name and no input file (valid)', async () => {
    const { b, out } = await prepare({
      state: 'red',
      git: leftoverGit({ mark: LEFTOVER_RUN, commits: 0 }),
    });
    expect(
      b.git.calls.filter((call) => call.method === 'removeWorktree').map((call) => call.args),
    ).toStrictEqual([[LEFTOVER, false]]);
    expect(b.git.calls.find((call) => call.method === 'addWorktree')?.args[0]).toMatchObject({
      path: LEFTOVER,
    });
    expect(b.log.events.filter((e) => e.event !== PACK_PROBLEM)).toStrictEqual([
      {
        slot: b.claimed.slot,
        runId: b.claimed.runId,
        event: 'leftover-worktree-removed',
        detail: {
          path: LEFTOVER,
          name: 'red-12',
          why: 'it holds no commit and no change of its own',
        },
      },
    ]);
    expect(b.files.texts.has(INPUT_FILE)).toBe(false);
    expect(out.kind === 'ordered' ? out.order.inputs.map((input) => input.name) : []).not.toContain(
      'resumed-worktree.md',
    );
  });

  it('[ADWO-72] a look-alike that carries no mark of this runner, or a mark of another login, is neither reused nor removed: the worktree gets the next suffix (invalid)', async () => {
    for (const mark of [undefined, 'someone/else/slot@20261217T090000Z']) {
      const { b, out } = await prepare({ state: 'red', git: leftoverGit({ mark, commits: 2 }) });
      expect(METHODS(b)).not.toContain('removeWorktree');
      expect(b.records).toStrictEqual(['red-12-2']);
      expect(b.files.texts.has(INPUT_FILE)).toBe(false);
      expect(out.kind === 'ordered' ? out.order.worktree?.path : '').toBe(
        '/main/.worktrees/red-12-2',
      );
    }
  });

  it('[ADWO-73] a git error while the leftover is inspected: nothing is removed or reused, and the worktree gets the next suffix (exceptional)', async () => {
    const b = bed({ state: 'red', git: leftoverGit({ mark: LEFTOVER_RUN, commits: 0 }) });
    b.git.failNext('status', 'fatal: cannot read the tree');
    const out = valueOf(await run(prepareOrder(b.context, b.claimed)));
    expect(METHODS(b)).not.toContain('removeWorktree');
    expect(b.records).toStrictEqual(['red-12-2']);
    expect(out.kind).toBe('ordered');
  });
});

export type { Marker };

describe('work-order upfront scratch: unit tests generated from this BDD description: Given a review item whose issue branch is on the remote or not, When prepareOrder runs, Then a red review order names a prepared scratch worktree of the issue branch in its inputs and keeps its own detached worktree as the folder of the harness, a red review with no branch on the remote gets no such input, and a code review or a plan review never gets one, a red review gets the test report (ADWO-83), and a code review gets the gate log index (ADWO-84)', () => {
  const SCRATCH_INPUT = 'scratch-worktree.md';

  it('[ADWO-80] red review with the branch on the remote: the order has its own detached worktree and the input file names the scratch worktree of the issue branch (valid)', async () => {
    const { b, out } = await prepare({ state: 'red-review', remote: true });
    const adds = b.git.calls.filter((call) => call.method === 'addWorktree').map((c) => c.args);
    expect(adds).toStrictEqual([
      [{ kind: 'detached', path: '/main/.worktrees/red-review-12', commitish: HEAD }],
      [
        {
          kind: 'detached',
          path: '/main/.worktrees/scratch/octo-mbp-mbp-worker-1@20261218T100000Z/red-review-12-scratch',
          commitish: 'origin/issue-12',
        },
      ],
    ]);
    expect(out.kind === 'ordered' ? out.order.inputs.map((input) => input.name) : []).toContain(
      SCRATCH_INPUT,
    );
    expect(out.kind === 'ordered' ? out.order.worktree?.path : '').toBe(
      '/main/.worktrees/red-review-12',
    );
  });

  it('[ADWO-81] red review with no branch on the remote: no scratch worktree and no input file, as before (invalid)', async () => {
    const { b, out } = await prepare({ state: 'red-review', remote: false });
    expect(b.git.calls.filter((call) => call.method === 'addWorktree')).toHaveLength(1);
    expect(out.kind === 'ordered' ? out.order.inputs.map((input) => input.name) : []).not.toContain(
      SCRATCH_INPUT,
    );
  });

  it('[ADWO-82] a code review with the branch on the remote gets no scratch worktree up front (exceptional)', async () => {
    const { b, out } = await prepare({
      state: 'code-review',
      remote: true,
      pull: pullOf({ number: PULL, checks: [check('lint', 'success')] }),
    });
    expect(b.git.calls.filter((call) => call.method === 'addWorktree')).toHaveLength(1);
    expect(out.kind === 'ordered' ? out.order.inputs.map((input) => input.name) : []).not.toContain(
      SCRATCH_INPUT,
    );
  });

  it('[ADWO-83] a red review order holds the test report of the director, and its rules say that the director runs every command (valid)', async () => {
    const { out } = await prepare({ state: 'red-review', remote: true });
    const names = out.kind === 'ordered' ? out.order.inputs.map((input) => input.name) : [];
    expect(names).toContain('test-report.md');
    const rules = out.kind === 'ordered' ? out.order.rules.join('\n') : '';
    expect(rules).toContain('The director runs every command');
    expect(rules).not.toContain('check-result');
  });

  it('[ADWO-84] a code review order holds the gate log index, which says none on this machine when no run folder is there (invalid)', async () => {
    const { b, out } = await prepare({
      state: 'code-review',
      remote: true,
      pull: pullOf({ number: PULL, checks: [check('lint', 'success')] }),
    });
    const names = out.kind === 'ordered' ? out.order.inputs.map((input) => input.name) : [];
    expect(names).toContain('gate-logs/index.md');
    expect(b.files.texts.get(`${SAMPLE_RUN_DIR}/inputs/gate-logs/index.md`)).toContain(
      'none on this machine',
    );
  });
});

describe('work-order stage time: unit tests generated from this BDD description: Given an item with or without stage markers, When prepareOrder runs, Then the result carries the time of the newest stage marker or null, both for an order and for a line with no model work', () => {
  it('[ADWO-74] an order carries the time of the newest stage marker of the item as stageSince, and null when the item has none (valid)', async () => {
    const marked = await prepare({ state: 'plan-review' });
    expect(marked.out.kind === 'ordered' ? marked.out.stageSince : 'no order').toBe(stampOf(1));
    const bare = await prepare({ state: 'plan' });
    expect(bare.out.kind === 'ordered' ? bare.out.stageSince : 'no order').toBeNull();
    const newest = await prepare({
      state: 'plan-review',
      comments: [
        comment(1, 'PLAN READY round=1 planner=a', 1),
        comment(2, 'PLAN READY round=2 planner=a', 9),
      ],
    });
    expect(newest.out.kind === 'ordered' ? newest.out.stageSince : 'no order').toBe(stampOf(9));
  });

  it('[ADWO-75] a line with no model work carries the stageSince of its newest stage marker (valid)', async () => {
    const waiting = await prepare({
      state: 'code-review',
      pull: pullOf({ number: PULL, checks: [check('test', 'in_progress')] }),
    });
    expect(waiting.out.kind === 'no-model' ? waiting.out.stageSince : 'ordered').toBe(stampOf(1));
  });

  it('[ADWO-76] a preparation that cannot read the issue fails and carries no stageSince (exceptional)', async () => {
    const b = bed({ state: 'plan-review' });
    b.tracker.failNext('comments', 'outage');
    const out = valueOf(await run(prepareOrder(b.context, b.claimed)));
    expect(out.kind).toBe('failed');
    expect(out).not.toHaveProperty('stageSince');
  });
});

describe('work-order PR in a fork: unit tests generated from this BDD description: Given a PR whose head is in another repository, When prepareOrder runs, Then a write order ends before the worktree with pull-head-in-fork (ADWO-90), a head repository that differs only in case is not a fork (ADWO-90B), and a read order does not take the branch of the fork as its branch (ADWO-91)', () => {
  it('[ADWO-90] a green order on a fork PR ends as pull-head-in-fork with no worktree made (invalid)', async () => {
    for (const state of ['green'] as const) {
      const { b, out } = await prepare({
        state,
        pull: pullOf({ number: PULL, branch: 'fork-branch', headRepository: 'other/repo' }),
      });
      expect(out.kind === 'failed' ? out.cause : out.kind).toBe('pull-head-in-fork');
      expect(METHODS(b)).not.toContain('addWorktree');
      expect(b.log.events.filter((e) => e.event !== PACK_PROBLEM)).toStrictEqual([
        {
          slot: b.claimed.slot,
          runId: b.claimed.runId,
          event: 'pull-head-in-fork',
          detail: { head: 'other/repo', repository: SAMPLE_REPOSITORY },
        },
      ]);
    }
  });

  it('[ADWO-90B] a head repository that differs from the configured one only in case is not a fork (exceptional)', async () => {
    const { b, out } = await prepare({
      state: 'green',
      pull: pullOf({
        number: PULL,
        branch: 'pr-branch',
        headRepository: SAMPLE_REPOSITORY.toUpperCase(),
      }),
    });
    expect(out.kind).toBe('ordered');
    expect(b.log.events.filter((e) => e.event !== PACK_PROBLEM)).toStrictEqual([]);
  });

  it('[ADWO-91] a code review order on a fork PR is ordered and its branch is issue-<n>, not the branch of the fork (valid)', async () => {
    const { out } = await prepare({
      state: 'code-review',
      pull: pullOf({ number: PULL, branch: 'fork-branch', headRepository: 'other/repo' }),
    });
    expect(out.kind).toBe('ordered');
    expect(JSON.stringify(out.kind === 'ordered' ? out.order.worktree : null)).not.toContain(
      'fork-branch',
    );
  });
});

function targetOf(out: Prepared): string | undefined {
  return out.kind === 'ordered' ? out.targetBranch : undefined;
}

describe('the target branch of an order: unit tests generated from this BDD description: Given an item whose local branch holds commits, is checked out elsewhere, or whose PR has an own branch, When prepareOrder makes a detached or a branch worktree, Then the order records the branch that the runner pushes to, and a detached worktree does not change it (ADWO-92 to ADWO-96)', () => {
  it('[ADWO-92] green: local branch with own commits and a remote branch gives a detached worktree and the target issue-12 (valid)', async () => {
    const { out } = await prepare({
      state: 'green',
      remote: true,
      pull: pullOf({ number: PULL, branch: 'issue-12' }),
      git: {
        branches: { 'issue-12': { sha: SAMPLE_SHA, ownCommits: 2, checkedOutAt: undefined } },
      },
    });
    expect(out.kind === 'ordered' ? out.order.worktree?.branch : 'x').toBeNull();
    expect(out.kind === 'ordered' ? out.order.worktree?.detached : false).toBe(true);
    expect(targetOf(out)).toBe('issue-12');
  });

  it('[ADWO-93] green: local branch checked out in another worktree gives a detached worktree and the target issue-12 (valid)', async () => {
    const { out } = await prepare({
      state: 'green',
      remote: true,
      pull: pullOf({ number: PULL, branch: 'issue-12' }),
      git: {
        branches: {
          'issue-12': { sha: SAMPLE_SHA, ownCommits: 0, checkedOutAt: '/main/.worktrees/old' },
        },
      },
    });
    expect(out.kind === 'ordered' ? out.order.worktree?.branch : 'x').toBeNull();
    expect(targetOf(out)).toBe('issue-12');
  });

  it('[ADWO-94] green: local commits and no remote branch give a detached worktree and the target issue-12 (valid)', async () => {
    const { out } = await prepare({
      state: 'green',
      pull: pullOf({ number: PULL, branch: 'issue-12' }),
      git: {
        branches: { 'issue-12': { sha: SAMPLE_SHA, ownCommits: 2, checkedOutAt: undefined } },
      },
    });
    expect(out.kind === 'ordered' ? out.order.worktree?.branch : 'x').toBeNull();
    expect(targetOf(out)).toBe('issue-12');
  });

  it('[ADWO-95] green with an own PR on another branch records that head branch as the target (valid)', async () => {
    const { out } = await prepare({
      state: 'green',
      remote: true,
      pull: pullOf({ number: PULL, branch: 'feature-x' }),
    });
    expect(targetOf(out)).toBe('feature-x');
  });

  it('[ADWO-96] a review order on a fork PR records issue-12 and never the branch of the fork (valid)', async () => {
    const { out } = await prepare({
      state: 'code-review',
      pull: pullOf({ number: PULL, branch: 'fork-branch', headRepository: 'other/repo' }),
    });
    expect(targetOf(out)).toBe('issue-12');
  });
});

describe('work-order tree facts: unit tests generated from this BDD description: Given a worktree that the runner makes, When the catch-up to origin/main is refused, Then the log names the path, the base and the commits behind, and the order carries the count; When a leftover worktree is kept, Then the log names it with the reason; When the prepare step runs, Then it gets the git port', () => {
  it('[ADWO-86] the prepare step gets the git port of the context, so that it reads the tracked status of the worktree before and after (valid)', async () => {
    const { b } = await prepare({ state: 'red' });
    const reads = b.git.calls.filter(
      (call) => call.method === 'status' && call.args[0] === RED_WORKTREE,
    );
    expect(reads.length).toBeGreaterThan(0);
  });

  it('[ADWO-97] a refused catch-up to main is logged with the path, the base and the commits behind, and the order carries the count (exceptional)', async () => {
    const { b, out } = await prepare({
      state: 'red',
      remote: true,
      git: { merge: 'conflict', ranges: { [`${RED_WORKTREE} HEAD..origin/main`]: 2 } },
    });
    expect(b.log.events).toContainEqual({
      slot: b.claimed.slot,
      runId: b.claimed.runId,
      event: 'catch-up-refused',
      detail: { path: RED_WORKTREE, base: 'origin/main', behind: 2 },
    });
    expect(out.kind === 'ordered' ? out.order.worktree?.behindMain : undefined).toBe(2);
  });

  it('[ADWO-116] a red or green item whose newest marker only misses its label swap keeps the pushed head, and the first green run after the approved tests still gets the merge of main (valid, invalid)', async () => {
    const merges = async (
      state: 'red' | 'green',
      comments: readonly TrackerComment[],
    ): Promise<readonly unknown[]> => {
      const folder = `/main/.worktrees/${state}-12`;
      const b = bed({
        state,
        remote: true,
        comments,
        pull: pullOf({ number: PULL, headSha: HEAD, body: 'RED-SHA: abc1234' }),
        git: { ranges: { [`${folder} HEAD..origin/main`]: 2 } },
      });
      b.git.failNext('merge', 'fatal: Not possible to fast-forward, aborting.');
      const out = valueOf(await run(prepareOrder(b.context, b.claimed)));
      const tree = out.kind === 'ordered' ? out.order.worktree : null;
      return [out.kind, METHODS(b).includes('mergedCommit'), tree?.behindMain];
    };
    const tests = [...FROZEN, comment(4, APPROVED('abc1234', 'red-review'), 4)];
    const ready = comment(5, `GREEN READY round=1 worker=a sha=${HEAD}`, 5);
    const approval = comment(6, APPROVED(HEAD, 'code-review'), 6);
    const held = ['ordered', false, 2];
    expect(await merges('red', [...PLAN_OK, ...FROZEN])).toStrictEqual(held);
    expect(await merges('green', [...PLAN_OK, ...tests, ready])).toStrictEqual(held);
    expect(await merges('green', [...PLAN_OK, ...tests, ready, approval])).toStrictEqual(held);
    const merged = ['ordered', true, undefined];
    expect(await merges('red', PLAN_OK)).toStrictEqual(merged);
    expect(await merges('green', [...PLAN_OK, ...tests])).toStrictEqual(merged);
  });

  it('[ADWO-117] a run that only repairs a missed label swap leaves a diverged leftover alone and gets a new worktree at the remote branch, and a run that works on takes the leftover (invalid, valid)', async () => {
    const madeAt = async (comments: readonly TrackerComment[]): Promise<readonly unknown[]> => {
      const left = leftoverGit({ mark: LEFTOVER_RUN, commits: 2 });
      const b = bed({
        state: 'red',
        remote: true,
        comments,
        git: {
          ...left,
          ranges: {
            ...left?.ranges,
            [`${LEFTOVER} origin/issue-12..HEAD`]: 2,
            [`${LEFTOVER} HEAD..origin/issue-12`]: 3,
          },
        },
      });
      const out = valueOf(await run(prepareOrder(b.context, b.claimed)));
      const kept = b.log.events.filter((event) => event.event === 'leftover-kept').length;
      return [out.kind === 'ordered' ? out.order.worktree?.path : out.kind, kept];
    };
    expect(await madeAt([...PLAN_OK, ...FROZEN])).toStrictEqual(['/main/.worktrees/red-12-2', 1]);
    expect(await madeAt(PLAN_OK)).toStrictEqual([LEFTOVER, 0]);
  });

  it('[ADWO-98] a worktree that caught up to main logs no refusal and carries no count (valid)', async () => {
    const { b, out } = await prepare({ state: 'red', remote: true });
    expect(b.log.events.map((event) => event.event)).not.toContain('catch-up-refused');
    expect(out.kind === 'ordered' ? out.order.worktree?.behindMain : 'x').toBeUndefined();
  });

  it('[ADWO-99] a leftover worktree that the runner keeps is logged with its path, name and reason (exceptional)', async () => {
    const { b } = await prepare({
      state: 'red',
      git: {
        ...leftoverGit({ mark: LEFTOVER_RUN, commits: 0 }),
        operations: { [LEFTOVER]: 'merge' },
      },
    });
    expect(b.log.events).toContainEqual({
      slot: b.claimed.slot,
      runId: b.claimed.runId,
      event: 'leftover-kept',
      detail: {
        path: LEFTOVER,
        name: 'red-12',
        why: 'an operation is in progress in it (merge)',
      },
    });
  });

  it('[ADWO-100] the limits and the prepare times of the context reach the order and the four commands (valid)', async () => {
    const b = bed({ state: 'red' });
    const context: PrepareContext = {
      ...b.context,
      limits: { inputRounds: 7, gateRounds: 4 },
      prepare: { stepMs: { install: 60_000 }, attempts: 1 },
    };
    const out = valueOf(await run(prepareOrder(context, b.claimed)));
    expect(out.kind === 'ordered' ? out.order.limits : undefined).toStrictEqual({
      inputRounds: 7,
      gateRounds: 4,
    });
    expect(b.exec.calls.map((call) => call.timeout)).toStrictEqual([
      60_000, 1_800_000, 600_000, 300_000,
    ]);
  });

  it('[ADWO-101] a context with no limits gives the order the limits of today (invalid)', async () => {
    const { out } = await prepare({ state: 'red' });
    expect(out.kind === 'ordered' ? out.order.limits : undefined).toStrictEqual({
      inputRounds: 5,
      gateRounds: 3,
    });
  });

  it('[ADWO-102] with one attempt and no time for the install, one failure ends the prepare (exceptional)', async () => {
    const exec = scriptedExec({ 'pnpm install --frozen-lockfile --prefer-offline': [1] });
    const b = bed({ state: 'red' }, exec);
    const context: PrepareContext = { ...b.context, prepare: { stepMs: {}, attempts: 1 } };
    const out = valueOf(await run(prepareOrder(context, b.claimed)));
    expect(out.kind).toBe('failed');
    expect(exec.calls).toHaveLength(1);
  });
  it('[ADWO-103] a fresh adopted tree skips the facts read, the add and the prepare commands, and the order holds the adopted path (valid)', async () => {
    const asks: AdoptAsk[] = [];
    const b = bed({ state: 'red' });
    const taken: AheadTaken = {
      kind: 'made',
      fresh: true,
      made: {
        kind: 'made',
        record: {
          path: RED_WORKTREE,
          name: 'red-12',
          branch: 'issue-12',
          detached: false,
          scratch: false,
          madeByThisRun: true,
        },
        baseSha: HEAD,
        note: 'prepared ahead for red-12',
        behindMain: 0,
        catchUpRefused: undefined,
      },
    };
    const context: PrepareContext = {
      ...b.context,
      adopt: (ask) => {
        asks.push(ask);
        return valueOp(taken);
      },
    };
    const out = valueOf(await run(prepareOrder(context, b.claimed)));
    expect(out.kind).toBe('ordered');
    expect(asks.map((ask) => [ask.state, ask.issue, ask.branch, ask.runId])).toStrictEqual([
      ['red', ISSUE, 'issue-12', b.claimed.runId],
    ]);
    expect(METHODS(b)).not.toContain('addWorktree');
    expect(METHODS(b)).not.toContain('localBranch');
    expect(b.exec.calls).toHaveLength(0);
    expect(out.kind === 'ordered' ? out.order.worktree?.path : undefined).toBe(RED_WORKTREE);
  });

  it('[ADWO-104] an adopted tree that is not fresh runs the prepare commands once on the adopted path and adds no tree (valid)', async () => {
    const b = bed({ state: 'red' });
    const context: PrepareContext = {
      ...b.context,
      adopt: () =>
        valueOp<AheadTaken>({
          kind: 'made',
          fresh: false,
          made: {
            kind: 'made',
            record: {
              path: RED_WORKTREE,
              name: 'red-12',
              branch: 'issue-12',
              detached: false,
              scratch: false,
              madeByThisRun: true,
            },
            baseSha: HEAD,
            note: undefined,
            behindMain: 0,
            catchUpRefused: undefined,
          },
        }),
    };
    const out = valueOf(await run(prepareOrder(context, b.claimed)));
    expect(out.kind).toBe('ordered');
    expect(b.exec.calls).toHaveLength(4);
    expect(b.exec.calls.every((call) => call.cwd === RED_WORKTREE)).toBe(true);
    expect(METHODS(b)).not.toContain('addWorktree');
  });

  it('[ADWO-105] an adopt port that gives none leaves the calls as they are today (valid, regression)', async () => {
    const plain = await prepare({ state: 'red' });
    const b = bed({ state: 'red' });
    const context: PrepareContext = {
      ...b.context,
      adopt: () => valueOp<AheadTaken>({ kind: 'none', why: 'no ahead tree' }),
    };
    const out = valueOf(await run(prepareOrder(context, b.claimed)));
    expect(out.kind).toBe('ordered');
    expect(METHODS(b)).toStrictEqual(METHODS(plain.b));
    expect(b.exec.calls).toHaveLength(4);
  });

  it('[ADWO-106] an adopt port that fails after the mark ends the order as worktree-add-failed with its record and adds no second tree (exceptional)', async () => {
    const b = bed({ state: 'red' });
    const record = {
      path: RED_WORKTREE,
      name: 'red-12',
      branch: 'issue-12',
      detached: false,
      scratch: false,
      madeByThisRun: true,
    };
    const context: PrepareContext = {
      ...b.context,
      adopt: () => valueOp<AheadTaken>({ kind: 'failed', detail: 'fast-forward refused', record }),
    };
    const out = valueOf(await run(prepareOrder(context, b.claimed)));
    expect(out).toStrictEqual({
      kind: 'failed',
      cause: 'worktree-add-failed',
      detail: 'fast-forward refused',
      worktree: record,
    });
    expect(METHODS(b)).not.toContain('addWorktree');
    expect(b.exec.calls).toHaveLength(0);
  });

  it('[ADWO-107] a continuation never asks the adopt port (invalid)', async () => {
    let asked = 0;
    const b = bed({
      state: 'red',
      claimed: {
        continues: { runId: 'octo/mbp/mbp-worker-1@20261218T090000Z', step: 'in-red', head: HEAD },
      },
    });
    const claimed = b.claimed;
    const context: PrepareContext = {
      ...b.context,
      adopt: () => {
        asked += 1;
        return valueOp<AheadTaken>({ kind: 'none', why: 'x' });
      },
    };
    await run(prepareOrder(context, claimed));
    expect(asked).toBe(0);
  });

  it('[ADWO-108] a context with no adopt port is unchanged (valid, regression)', async () => {
    const { b, out } = await prepare({ state: 'red' });
    expect(out.kind).toBe('ordered');
    expect('adopt' in b.context).toBe(false);
    expect(b.exec.calls).toHaveLength(4);
  });

  it('[ADWO-121] a claim with a ready room of the pool runs no install and no build, a room over a changed source file runs only the build, and a room over a changed manifest runs every step (valid, invalid)', async () => {
    const room: PoolNote = {
      sha: 'e'.repeat(40),
      at: '2026-12-24T10:00:00.000Z',
      modules: 'm',
      projects: ['packages/core', 'packages/schema'],
      steps: { 'build-lint': ['packages/core'], 'sync-website': [] },
    };
    for (const [changed, count] of [
      [['packages/schema/src/a.ts'], 0],
      [['packages/core/src/a.ts'], 1],
      [['package.json'], 4],
    ] as const) {
      const b = bed({ state: 'red' });
      const git = { ...b.context.git, changedFiles: () => valueOp(changed) };
      const takeRoom: TakeRoom = ({ add }) =>
        op('room-given')(async (ctx) => {
          await ctx.use(attemptGit(b.context.git.addWorktree(add)));
          b.files.texts.set(`${add.path}/${HOOK_FILE}`, 'hook');
          return room;
        });
      const context: PrepareContext = { ...b.context, git, takeRoom };
      const out = valueOf(await run(prepareOrder(context, b.claimed)));
      expect(out.kind).toBe('ordered');
      expect(METHODS(b).filter((name) => name === 'addWorktree')).toHaveLength(1);
      expect(b.exec.calls).toHaveLength(count);
    }
  });
});

const POLL_LIMIT = 200;

describe('work-order inputs beside the prepare: unit tests generated from this BDD description: Given a worktree order whose prepare takes minutes, When the order is prepared, Then the reads of the inputs start as soon as the branch facts are read and run while the prepare commands run, the collected files are used as they are and are read once, an end of the prepare drops them, and an order with no worktree or an adopted tree collects after the tree as before', () => {
  interface Probe {
    waited: boolean;
    sawDiff: boolean;
  }

  function gated(b: Bed, probe: Probe): PrepareContext {
    const exec: Exec = (input) =>
      op<{ errors: ExecError }>('gated-exec')(async (ctx) => {
        if (!probe.waited) {
          probe.waited = true;
          for (let at = 0; at < POLL_LIMIT && !METHODS(b).includes('diff'); at += 1) {
            await ctx.sleep(0);
          }
          probe.sawDiff = METHODS(b).includes('diff');
        }
        return ctx.use(b.exec(input));
      });
    return { ...b.context, exec };
  }

  const GREEN: Seed = {
    state: 'green',
    remote: true,
    pull: pullOf({ number: PULL, checks: [check('lint', 'success')] }),
  };

  it('[ADWO-109] the diff of the branch is read while the first prepare command waits, so the collect does not follow the prepare (valid)', async () => {
    const b = bed(GREEN);
    const probe: Probe = { waited: false, sawDiff: false };
    const out = valueOf(await run(prepareOrder(gated(b, probe), b.claimed)));
    expect(probe.sawDiff).toBe(true);
    expect(out.kind).toBe('ordered');
    expect(out.kind === 'ordered' ? out.order.inputs.map((input) => input.name) : []).toContain(
      'diff.patch',
    );
  });

  it('[ADWO-110] the inputs are read once beside the one read of the changed files of the branch for the prepare, and the same files reach the order as when the collect follows the prepare (regression)', async () => {
    const early = bed(GREEN);
    const concurrent = valueOf(
      await run(prepareOrder(gated(early, { waited: false, sawDiff: false }), early.claimed)),
    );
    const adopting = bed(GREEN);
    const serial = valueOf(
      await run(
        prepareOrder(
          { ...adopting.context, adopt: () => valueOp<AheadTaken>({ kind: 'none', why: 'none' }) },
          adopting.claimed,
        ),
      ),
    );
    const names = (out: Prepared): readonly string[] =>
      out.kind === 'ordered' ? out.order.inputs.map((input) => input.name) : [];
    expect(names(concurrent)).toStrictEqual(names(serial));
    const diffs = early.git.calls.filter((call) => call.method === 'diff');
    const inputDiffs = diffs.filter((call) => call.args[1] !== 'origin/main...HEAD');
    expect(inputDiffs).toHaveLength(2);
    expect(diffs).toHaveLength(3);
  });

  it('[ADWO-111] a failed prepare ends the order as failed with the record, and nothing is written for the order (exceptional)', async () => {
    const exec = scriptedExec({ 'pnpm install --frozen-lockfile --prefer-offline': [1, 1, 1] });
    const { b, out } = await prepare(GREEN, exec);
    expect(out.kind === 'failed' ? out.cause : out.kind).toBe(
      'prepare-failed: pnpm install --frozen-lockfile --prefer-offline',
    );
    expect(b.files.texts.has(ORDER_FILE)).toBe(false);
  });

  it('[ADWO-112] an order with no worktree (decide) still collects its inputs and writes the order (valid)', async () => {
    const { b, out } = await prepare({ state: 'decide' });
    expect(out.kind).toBe('ordered');
    expect(b.exec.calls).toHaveLength(0);
    expect(b.files.texts.has(ORDER_FILE)).toBe(true);
  });

  it('[ADWO-113] with orderSpeed.upfrontScratch off a red review makes no second tree, keeps the test report and names no scratch input (valid)', async () => {
    const b = bed({ state: 'red-review', remote: true });
    const context: PrepareContext = {
      ...b.context,
      orderSpeed: { nextQuestionCacheMs: 0, upfrontScratch: false },
    };
    const out = valueOf(await run(prepareOrder(context, b.claimed)));
    const names = out.kind === 'ordered' ? out.order.inputs.map((input) => input.name) : [];
    expect(names).toContain('test-report.md');
    expect(names).not.toContain('scratch-worktree.md');
    expect(b.git.calls.filter((call) => call.method === 'addWorktree')).toHaveLength(1);
  });

  it('[ADWO-114] with orderSpeed.upfrontScratch on, or no orderSpeed at all, the scratch is made up front as before (regression)', async () => {
    const b = bed({ state: 'red-review', remote: true });
    const context: PrepareContext = {
      ...b.context,
      orderSpeed: { nextQuestionCacheMs: 0, upfrontScratch: true },
    };
    const out = valueOf(await run(prepareOrder(context, b.claimed)));
    expect(out.kind === 'ordered' ? out.order.inputs.map((input) => input.name) : []).toContain(
      'scratch-worktree.md',
    );
    expect(b.git.calls.filter((call) => call.method === 'addWorktree')).toHaveLength(2);
  });

  it('[ADWO-119] with orderSpeed.prepareSteps a code review runs no prepare step, and the order and its text say that the worktree is not built (valid)', async () => {
    const b = bed({
      state: 'code-review',
      remote: true,
      pull: pullOf({ number: PULL, checks: [check('lint', 'success')] }),
    });
    const speed = { nextQuestionCacheMs: 0, upfrontScratch: true };
    const orderSpeed = { ...speed, prepareSteps: { 'code-review': [] } };
    const out = valueOf(await run(prepareOrder({ ...b.context, orderSpeed }, b.claimed)));
    expect(b.exec.calls).toHaveLength(0);
    expect(out.kind).toBe('ordered');
    expect(b.files.texts.get(`${SAMPLE_RUN_DIR}/tree-steps.json`)).toBe('[]\n');
    expect(b.files.texts.get(`${SAMPLE_RUN_DIR}/work-order.md`)).toContain(
      'It is not installed and not built.',
    );
  });

  it('[ADWO-120] with orderSpeed.prepareSteps a red review installs and builds its two worktrees and skips the website files and the hooks (valid)', async () => {
    const b = bed({ state: 'red-review', remote: true });
    const speed = { nextQuestionCacheMs: 0, upfrontScratch: true };
    const orderSpeed = { ...speed, prepareSteps: { 'red-review': ['install', 'build-lint'] } };
    const out = valueOf(await run(prepareOrder({ ...b.context, orderSpeed }, b.claimed)));
    expect(out.kind).toBe('ordered');
    const ran = b.exec.calls.map((call) => call.args.join(' '));
    expect(ran.filter((args) => args.startsWith('install'))).toHaveLength(2);
    expect(ran).not.toContain('nx run website:sync');
    expect(ran).not.toContain('run prepare');
  });

  it('[ADWO-124] a code review that takes a room of the pool runs no step, and its order names the steps that the room has, so a room over a changed manifest is the only one that installs later (valid, invalid)', async () => {
    const room: PoolNote = {
      sha: 'e'.repeat(40),
      at: '2026-12-24T10:00:00.000Z',
      modules: 'm',
      projects: ['packages/core', 'packages/schema'],
      steps: { 'build-lint': ['packages/core'], 'sync-website': [] },
    };
    for (const [changed, steps, text] of [
      [
        ['packages/schema/src/a.ts'],
        ['install', 'build-lint', 'sync-website', 'hooks'],
        'It is installed and built, and its hooks are installed.',
      ],
      [
        ['packages/core/src/a.ts'],
        ['install', 'sync-website', 'hooks'],
        'It is not installed and not built.',
      ],
      [['package.json'], [], 'It is not installed and not built.'],
    ] as const) {
      const b = bed({
        state: 'code-review',
        remote: true,
        pull: pullOf({ number: PULL, checks: [check('lint', 'success')] }),
      });
      const git = { ...b.context.git, changedFiles: () => valueOp(changed) };
      const takeRoom: TakeRoom = ({ add }) =>
        op('room-given')(async (ctx) => {
          await ctx.use(attemptGit(b.context.git.addWorktree(add)));
          return room;
        });
      const orderSpeed = {
        nextQuestionCacheMs: 0,
        upfrontScratch: true,
        prepareSteps: { 'code-review': [] },
      };
      const context: PrepareContext = { ...b.context, git, takeRoom, orderSpeed };
      const out = valueOf(await run(prepareOrder(context, b.claimed)));
      expect(b.exec.calls).toHaveLength(0);
      expect(out.kind).toBe('ordered');
      expect(b.files.texts.get(`${SAMPLE_RUN_DIR}/tree-steps.json`)).toBe(
        `${JSON.stringify(steps)}\n`,
      );
      expect(b.files.texts.get(`${SAMPLE_RUN_DIR}/work-order.md`)).toContain(text);
    }
  });

  it('[ADWO-123] a state that orderSpeed.prepareSteps does not name runs all four steps (invalid)', async () => {
    const b = bed({ state: 'red' });
    const speed = { nextQuestionCacheMs: 0, upfrontScratch: true };
    const orderSpeed = { ...speed, prepareSteps: { 'code-review': [] } };
    const out = valueOf(await run(prepareOrder({ ...b.context, orderSpeed }, b.claimed)));
    expect(b.exec.calls).toHaveLength(4);
    expect(out.kind === 'ordered' ? out.order.worktree : null).not.toHaveProperty('steps');
  });

  it('[ADWO-115] with orderSpeed.nextQuestionCacheMs the second order of the same tracker reads no question number and gets the next free one (valid)', async () => {
    const first = bed({ state: 'plan' });
    const second = bed({ state: 'plan' });
    const speed = { nextQuestionCacheMs: 60_000, upfrontScratch: true };
    const numbers: unknown[] = [];
    for (const one of [first, second]) {
      const context: PrepareContext = { ...one.context, tracker: first.tracker, orderSpeed: speed };
      await run(prepareOrder(context, one.claimed));
      const text = one.files.texts.get(`${SAMPLE_RUN_DIR}/inputs/next-question.json`) ?? '{}';
      numbers.push(JSON.parse(text));
    }
    expect(first.tracker.calls.filter((call) => call.method === 'newestQuestion')).toHaveLength(1);
    expect(numbers).toStrictEqual([
      { newest: 0, next: 1 },
      { newest: 0, next: 2 },
    ]);
  });

  it('[ADWO-119] with wip on and a branch wip/<issue> on the remote the order lists the input that names the fetched branch, and with wip off it reads nothing of it (valid, invalid)', async () => {
    const git = { remote: { 'origin/main': HEAD, [`wip/${String(ISSUE)}`]: SAMPLE_SHA } };
    for (const wip of [true, false]) {
      const b = bed({ state: 'red', comments: PLAN_OK, git });
      const out = valueOf(await run(prepareOrder({ ...b.context, wip }, b.claimed)));
      const names = out.kind === 'ordered' ? out.order.inputs.map((input) => input.name) : [];
      expect(names.includes('wip-branch.md')).toBe(wip);
      const text = b.files.texts.get(`${SAMPLE_RUN_DIR}/inputs/wip-branch.md`) ?? '';
      expect(text.includes(`origin/wip/${String(ISSUE)}`)).toBe(wip);
      const fetched = b.git.calls.filter((call) => call.args.includes(`wip/${String(ISSUE)}`));
      expect(fetched.map((call) => call.method)).toStrictEqual(wip ? ['remoteHead', 'fetch'] : []);
    }
  });

  it('[ORDT-01] an order with a meter has the place of its snapshot, its steps, its tree, its inputs and its write, and one that stops early has only the first (valid, exceptional)', async () => {
    const meter = opMeter(() => SAMPLE_TIME);
    const b = bed({ state: 'red', comments: PLAN_OK });
    const made = valueOf(await run(prepareOrder({ ...b.context, meter }, b.claimed)));
    expect(made.kind).toBe('ordered');
    expect(meter.spans().map(([name]) => name)).toStrictEqual([
      'order:snapshot',
      'order:steps',
      'order:tree',
      'order:inputs',
      'order:write',
    ]);
    expect(meter.steps()).toStrictEqual({});
    const early = opMeter(() => SAMPLE_TIME);
    const stopped = bed({ state: 'red', comments: PLAN_OK });
    stopped.controller.abort();
    valueOf(await run(prepareOrder({ ...stopped.context, meter: early }, stopped.claimed)));
    expect(early.spans().map(([name]) => name)).toStrictEqual(['order:snapshot']);
  });

  it('[ADWO-125] with the key mergeNeedsThreads a merge whose threads cannot be read two times starts no session, and one failed read, another state or no key goes on (valid, invalid, exceptional)', async () => {
    const outOf = async (
      seed: Seed,
      failures: readonly FailureClass[],
      mergeNeedsThreads = true,
    ): Promise<Prepared> => {
      const b = bed(seed);
      for (const failure of failures) b.tracker.failNext('reviewThreads', failure);
      return valueOf(await run(prepareOrder({ ...b.context, mergeNeedsThreads }, b.claimed)));
    };
    const merge: Seed = { state: 'merge' };
    expect((await outOf(merge, ['outage'])).kind).toBe('ordered');
    const outage = await outOf(merge, ['outage', 'outage']);
    expect(outage).toMatchObject({ kind: 'failed', cause: 'snapshot-unreadable' });
    expect(outage.kind === 'failed' ? outage.detail : '').toContain('pr-threads.json: outage');
    const limited = await outOf(merge, ['rate-limited', 'rate-limited']);
    expect(limited).toMatchObject({ kind: 'failed', cause: 'rate-limited' });
    expect((await outOf({ state: 'code-review' }, ['outage', 'outage'])).kind).toBe('ordered');
    expect((await outOf(merge, ['outage', 'outage'], false)).kind).toBe('ordered');
  });

  it('[ADWO-126] the order holds the run targets of the config, and an order with no such key has no list (valid, invalid)', async () => {
    const b = bed({ state: 'plan' });
    const runTargets = ['test', 'jscpd'];
    const made = valueOf(await run(prepareOrder({ ...b.context, runTargets }, b.claimed)));
    expect(made.kind === 'ordered' ? made.order.runTargets : []).toStrictEqual(runTargets);
    const { out } = await prepare({ state: 'plan' });
    expect(out.kind === 'ordered' ? 'runTargets' in out.order : true).toBe(false);
  });
});
