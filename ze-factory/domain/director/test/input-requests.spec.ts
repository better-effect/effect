import { unreachable } from '@better-effect/core';
import { fakeClock, op, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { TrackerError } from '@better-effect/zf-model';
import type { WorkOrder, WorkState, WorktreeRecord } from '@better-effect/zf-model';
import { answerRequests, askedOf, requestFilesOf } from '@better-effect/zf-work-order';
import type {
  Answered,
  InputRequest,
  RequestContext,
  RequestRun,
} from '@better-effect/zf-work-order';
import { removeWorktree } from '../src/finish-worktree.ts';
import { HOOK_FILE } from '@better-effect/zf-worktrees';
import { serialLock } from '@better-effect/zf-model';
import { finishBench } from '../src/testkit/finish-bench.ts';
import {
  FAKE_SHA,
  fakeGit,
  fakeTracker,
  sampleIssue,
  sampleOrder,
  sampleRun,
  SAMPLE_REPOSITORY,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  SAMPLE_TIME,
  scriptedExec,
  stopper,
} from '@better-effect/zf-testkit';
import type {
  FakeGit,
  GitSeed,
  FakeTracker,
  ScriptedExec,
  Stopper,
} from '@better-effect/zf-testkit';
import { sampleClaimed } from '@better-effect/zf-claims/testkit';
import {
  check,
  comment,
  MARKER_TEXTS,
  pullOf,
  review,
  valueOf,
} from '@better-effect/zf-process-rules/testkit';
import { memoryFolder, recorded } from '@better-effect/zf-state/testkit';
import type { MemoryFolder } from '@better-effect/zf-state/testkit';

const ISSUE = 12;
const OTHER = 30;
const PULL = 41;
const INPUTS = `${SAMPLE_RUN_DIR}/inputs`;

interface Seed {
  readonly state?: WorkState;
  readonly rounds?: number;
  readonly pickPosted?: boolean;
  readonly worktree?: boolean;
  readonly pull?: ReturnType<typeof pullOf>;
  readonly git?: GitSeed;
  readonly exec?: ScriptedExec;
  readonly onCall?: (controller: Stopper) => void;
}

interface Bed {
  readonly context: RequestContext;
  readonly runOf: RequestRun;
  readonly tracker: FakeTracker;
  readonly git: FakeGit;
  readonly files: MemoryFolder;
  readonly exec: ScriptedExec;
  readonly records: { worktree?: WorktreeRecord; rounds?: number }[];
}

function orderOf(state: WorkState, worktree: boolean): WorkOrder {
  return sampleOrder({
    state,
    runDir: SAMPLE_RUN_DIR,
    issue: { number: ISSUE, title: 'the item', url: 'https://example.test/12' },
    pull: null,
    worktree: worktree
      ? { path: '/main/.worktrees/red-12', branch: 'issue-12', detached: false, baseSha: 'a' }
      : null,
  });
}

const SCRATCH = `/main/.worktrees/scratch/${SAMPLE_RUN.replaceAll('/', '-')}`;

function bed(seed: Seed = {}): Bed {
  const state = seed.state ?? 'plan';
  const clock = fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' });
  const tracker = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: [
        sampleIssue({ number: ISSUE, labels: [`stage:${state}`], title: 'the item' }),
        sampleIssue({ number: OTHER, labels: ['stage:plan'], title: 'other thing' }),
      ],
      pulls: [seed.pull ?? pullOf({ number: PULL, checks: [check('lint', 'failure')] })],
      comments: {
        [ISSUE]: [comment(1, 'PLAN READY round=1 planner=a', 1)],
        [OTHER]: [comment(2, 'a remark', 2)],
      },
    },
    clock,
  );
  const git = fakeGit(seed.git ?? { remote: { 'issue-12': 'b'.repeat(40) } });
  const files = memoryFolder();
  const controller = stopper();
  const exec =
    seed.exec ??
    scriptedExec(
      {},
      {
        onCall: (input) => {
          if (input.args.join(' ') === 'run prepare') {
            files.texts.set(`${input.cwd ?? ''}/${HOOK_FILE}`, 'hook');
          }
          seed.onCall?.(controller);
        },
      },
    );
  const records: { worktree?: WorktreeRecord; rounds?: number }[] = [];
  const context: RequestContext = {
    tracker,
    git,
    exec,
    files,
    lock: serialLock(),
    instance: 'inst-a',
    mainClone: '/main',
    worktreesFolder: '.worktrees',
    nxCacheFolder: '.nx/cache',
    builtFiles: [],
    questionQueue: 730,
    markerTexts: MARKER_TEXTS,
    rows: [{ key: 'r1', file: 'f', from: [state], to: 'closed', event: undefined }],
    signal: controller.signal,
    now: () => SAMPLE_TIME,
    record: (patch) => {
      records.push(patch);
      return recorded();
    },
  };
  const runOf: RequestRun = {
    order: orderOf(state, seed.worktree === true),
    rounds: seed.rounds ?? 0,
    pickPosted: seed.pickPosted ?? true,
    claimed: sampleClaimed({ state, issue: ISSUE }),
  };
  return { context, runOf, tracker, git, files, exec, records };
}

async function answer(b: Bed, requests: readonly InputRequest[]): Promise<Answered> {
  return valueOf(await run(answerRequests(b.context, b.runOf, requests)));
}

function followUp(out: Answered): Extract<Answered, { kind: 'follow-up' }> {
  return out.kind === 'follow-up' ? out : unreachable(`expected a follow-up, got ${out.kind}`);
}

const names = (b: Bed): string[] =>
  [...b.files.texts.keys()]
    .filter((key) => key.startsWith(`${INPUTS}/`))
    .map((key) => key.slice(INPUTS.length + 1));

describe('input-requests: unit tests generated from this BDD description: Given a work order, a run with a count of rounds and fakes for the tracker, git, exec and the run folder, When answerRequests gets the requests of a needs-input result, Then each request is read into a file under inputs, a read that fails becomes a file that names the error, the sixth round fails, own-issue reads follow the state, a scratch worktree is made and prepared, a run folder that cannot be written fails the run, and an abort stops it', () => {
  it('[ADIR-01] an issue request: the issue text and its comments are written and the follow-up names them', async () => {
    const b = bed();
    const out = followUp(await answer(b, [{ kind: 'issue', number: OTHER }]));
    expect(names(b)).toStrictEqual(['issue-30.md', 'issue-30-comments.json']);
    expect(b.files.texts.get(`${INPUTS}/issue-30.md`)).toContain('other thing');
    expect(b.files.texts.get(`${INPUTS}/issue-30-comments.json`)).toContain('a remark');
    expect(out.cause.kind === 'inputs' ? out.cause.asked : []).toStrictEqual(['issue 30']);
    expect(out.path).toBe(`${SAMPLE_RUN_DIR}/work-order-2.md`);
    expect(b.records).toStrictEqual([{ rounds: 1 }]);
  });

  it('[ADIR-02] a PR request: four files for the PR', async () => {
    const b = bed();
    await answer(b, [{ kind: 'pr', number: PULL }]);
    expect(names(b)).toStrictEqual([
      'pr-41.json',
      'pr-41-comments.json',
      'pr-41-reviews.json',
      'pr-41-review-comments.json',
      'pr-41-checks.json',
    ]);
  });

  it('[ADIR-03] two searches in one round: search-1.json and search-1-2.json', async () => {
    const b = bed();
    await answer(b, [
      { kind: 'search', query: 'other' },
      { kind: 'search', query: 'item' },
    ]);
    expect(names(b)).toStrictEqual(['search-1.json', 'search-1-2.json']);
    expect(b.files.texts.get(`${INPUTS}/search-1.json`)).toContain('other thing');
  });

  it('[ADIR-04] a failed-log request: the log is written under failed-logs', async () => {
    const b = bed();
    await answer(b, [{ kind: 'failed-log', run: 77 }]);
    expect(names(b)).toStrictEqual(['failed-logs/77.log']);
  });

  it('[ADIR-05] a read that fails with rate-limited: a file that names the error, the other requests still land', async () => {
    const b = bed();
    b.tracker.failNext('comments', 'rate-limited');
    const out = followUp(
      await answer(b, [
        { kind: 'issue', number: OTHER },
        { kind: 'failed-log', run: 5 },
      ]),
    );
    expect(b.files.texts.get(`${INPUTS}/issue-30-comments.json`)).toContain('rate-limited');
    expect(names(b)).toContain('failed-logs/5.log');
    expect(
      out.cause.kind === 'inputs' ? out.cause.failed.map((item) => item.asked) : [],
    ).toStrictEqual(['issue 30']);
  });

  it('[ADIR-06] the sixth round: too-many-input-rounds and nothing is recorded or written', async () => {
    const b = bed({ rounds: 5 });
    const out = await answer(b, [{ kind: 'issue', number: OTHER }]);
    expect(out.kind === 'failed' ? out.cause : out.kind).toBe('too-many-input-rounds');
    expect(b.records).toStrictEqual([]);
    expect(names(b)).toStrictEqual([]);
  });

  it('[ADIR-07] the fifth round still answers and records round 5', async () => {
    const b = bed({ rounds: 4 });
    const out = await answer(b, [{ kind: 'issue', number: OTHER }]);
    expect(out.kind).toBe('follow-up');
    expect(b.records).toStrictEqual([{ rounds: 5 }]);
  });

  it('[ADIR-08] the own issue in plan: the inputs of the state are written again', async () => {
    const b = bed({ state: 'plan' });
    const out = await answer(b, [{ kind: 'issue', number: ISSUE }]);
    expect(out.kind).toBe('follow-up');
    expect(names(b)).toContain('issue.md');
  });

  it('[ADIR-09] the own issue in decide before the pick is posted: a failed-request file and a follow-up, not a failed run (invalid)', async () => {
    const b = bed({ state: 'decide', pickPosted: false });
    const out = followUp(await answer(b, [{ kind: 'issue', number: ISSUE }]));
    expect(b.files.texts.get(`${INPUTS}/issue-12-r1.md`)).toBe(
      'request failed: refused: the comments of the decision come after your pick; post your pick first, as "How you answer" says\n',
    );
    expect(out.cause).toMatchObject({
      kind: 'inputs',
      failed: [{ asked: 'issue 12', file: `${SAMPLE_RUN_DIR}/inputs/issue-12-r1.md` }],
    });
  });

  it('[ADIR-10] the own issue in decide after the pick is posted: the decide comments are written', async () => {
    const b = bed({ state: 'decide', pickPosted: true });
    const out = await answer(b, [{ kind: 'issue', number: ISSUE }]);
    expect(out.kind).toBe('follow-up');
  });

  it('[ADIR-11] a scratch worktree on origin/main in plan: a detached worktree in the scratch folder of the worktrees folder, listed in the run folder, not recorded as the worktree of the run, five commands', async () => {
    const b = bed();
    const out = followUp(await answer(b, [{ kind: 'scratch-worktree', base: 'origin/main' }]));
    const path = `${SCRATCH}/plan-12-scratch`;
    expect(b.git.calls.find((call) => call.method === 'addWorktree')?.args).toStrictEqual([
      { kind: 'detached', path, commitish: 'origin/main' },
    ]);
    expect(b.exec.calls).toHaveLength(5);
    expect(b.records.map((record) => record.worktree)).toStrictEqual([undefined]);
    expect(out.cause.kind === 'inputs' ? out.cause.scratch?.path : '').toBe(path);
    expect(
      JSON.parse(b.files.texts.get(`${SAMPLE_RUN_DIR}/scratch-worktrees.jsonl`) ?? ''),
    ).toStrictEqual({
      path,
      base: 'origin/main',
      conflicts: [],
      prepared: true,
      sha: FAKE_SHA,
    });
  });

  it('[ADIR-12] a scratch worktree merged with main and a conflict: the conflicting files are named, the install is skipped, and the follow-up says the tree is not installed', async () => {
    const b = bed({
      git: {
        remote: { 'issue-12': 'b'.repeat(40) },
        mergedCommits: {
          'origin/issue-12|origin/main': { sha: 'd'.repeat(40), conflicts: ['a.ts', 'c.ts'] },
        },
      },
    });
    const out = followUp(
      await answer(b, [{ kind: 'scratch-worktree', base: 'issue-branch-merged-with-main' }]),
    );
    expect(out.cause.kind === 'inputs' ? out.cause.scratch : undefined).toMatchObject({
      conflicts: ['a.ts', 'c.ts'],
      prepared: false,
    });
    expect(b.exec.calls).toHaveLength(0);
  });

  it('[ADIR-13] a review run that has a worktree gets a scratch worktree of its own in the scratch folder of the worktrees folder, and its run worktree stays as it is', async () => {
    const b = bed({ worktree: true, state: 'red-review' });
    const out = followUp(await answer(b, [{ kind: 'scratch-worktree', base: 'origin/main' }]));
    const path = `${SCRATCH}/red-review-12-scratch`;
    expect(b.git.calls.find((call) => call.method === 'addWorktree')?.args).toStrictEqual([
      { kind: 'detached', path, commitish: 'origin/main' },
    ]);
    expect(b.files.texts.has(`${INPUTS}/scratch-worktree.txt`)).toBe(false);
    expect(b.records.map((record) => record.worktree)).toStrictEqual([undefined]);
    expect(out.cause.kind === 'inputs' ? out.cause.scratch?.path : '').toBe(path);
    expect(path).not.toBe(b.runOf.order.worktree?.path);
  });

  it('[ADIR-23] a code-review run with a worktree and an issue branch on the remote gets a scratch on that branch (valid)', async () => {
    const b = bed({ worktree: true, state: 'code-review' });
    const out = followUp(await answer(b, [{ kind: 'scratch-worktree', base: 'issue-branch' }]));
    expect(b.git.calls.map((call) => call.method)).toContain('addWorktree');
    expect(out.cause.kind === 'inputs' ? out.cause.scratch?.base : '').toBe('issue-branch');
  });

  it('[ADIR-24] a review run with a worktree and no remote branch still gets the note and no worktree (invalid)', async () => {
    const b = bed({ worktree: true, state: 'code-review', git: { remote: {} } });
    await answer(b, [{ kind: 'scratch-worktree', base: 'issue-branch' }]);
    expect(b.files.texts.get(`${INPUTS}/scratch-worktree.txt`)).toContain('no remote branch');
    expect(b.git.calls.map((call) => call.method)).not.toContain('addWorktree');
  });

  it('[ADIR-14] a scratch worktree on a branch that is not on the remote: a note, no worktree', async () => {
    const b = bed({ git: { remote: {} } });
    await answer(b, [{ kind: 'scratch-worktree', base: 'issue-branch' }]);
    expect(b.files.texts.get(`${INPUTS}/scratch-worktree.txt`)).toContain('no remote branch');
  });

  it('[ADIR-15] a scratch worktree whose install fails three times: a note names the failed step and the log', async () => {
    const exec = scriptedExec({ 'pnpm install --frozen-lockfile --prefer-offline': [1, 1, 1] });
    const b = bed({ exec });
    const out = followUp(await answer(b, [{ kind: 'scratch-worktree', base: 'origin/main' }]));
    expect(b.files.texts.get(`${INPUTS}/scratch-worktree.txt`)).toContain('prepare-failed');
    expect(out.cause.kind === 'inputs' ? out.cause.scratch : 'x').toBeUndefined();
  });

  it('[ADIR-16] a run folder that cannot be written: run-folder-unwritable', async () => {
    const b = bed();
    b.files.failNext('writeText');
    const out = await answer(b, [{ kind: 'issue', number: OTHER }]);
    expect(out.kind === 'failed' ? out.cause : out.kind).toBe('run-folder-unwritable');
  });

  it('[ADIR-17] an abort while the scratch worktree is prepared: stopped', async () => {
    const b = bed({
      onCall: (controller) => {
        controller.abort();
      },
    });
    const out = await answer(b, [{ kind: 'scratch-worktree', base: 'origin/main' }]);
    expect(out.kind).toBe('stopped');
  });

  it('[ADIR-19] a scratch worktree with uncommitted edits is kept at the finish of the run and is never removed by force (invalid)', async () => {
    const b = bed({
      git: { remote: { 'issue-12': 'b'.repeat(40) }, status: ['?? measurement.ts'] },
    });
    await answer(b, [{ kind: 'scratch-worktree', base: 'origin/main' }]);
    const finish = finishBench();
    const ends = valueOf(
      await run(
        removeWorktree(
          { ...finish.deps, git: b.git, mainClone: '/main' },
          sampleRun({ runDir: SAMPLE_RUN_DIR }),
          'remove',
        ),
      ),
    );
    expect(ends).toStrictEqual([
      {
        path: `${SCRATCH}/plan-12-scratch`,
        kind: 'kept',
        why: '1 files are not committed',
      },
    ]);
    expect(b.git.calls.some((call) => call.method === 'removeWorktree')).toBe(false);
  });

  it('[ADIR-19B] a clean scratch worktree of the run is removed at the finish of the run, with no force (valid)', async () => {
    const b = bed({ git: { remote: { 'issue-12': 'b'.repeat(40) } } });
    await answer(b, [{ kind: 'scratch-worktree', base: 'origin/main' }]);
    const finish = finishBench();
    const ends = valueOf(
      await run(
        removeWorktree(
          { ...finish.deps, git: b.git, mainClone: '/main' },
          sampleRun({ runDir: SAMPLE_RUN_DIR }),
          'remove',
        ),
      ),
    );
    expect(ends.map((end) => end.kind)).toStrictEqual(['removed']);
    expect(b.git.calls.find((call) => call.method === 'removeWorktree')?.args).toStrictEqual([
      `${SCRATCH}/plan-12-scratch`,
      false,
    ]);
  });

  it('[ADIR-20] a second scratch request with another base makes another scratch, and the same base again is reused', async () => {
    const b = bed();
    const first = followUp(await answer(b, [{ kind: 'scratch-worktree', base: 'origin/main' }]));
    const second = followUp(await answer(b, [{ kind: 'scratch-worktree', base: 'issue-branch' }]));
    const again = followUp(await answer(b, [{ kind: 'scratch-worktree', base: 'origin/main' }]));
    const scratches = [first, second, again].map((out) =>
      out.cause.kind === 'inputs' ? [out.cause.scratch?.path, out.cause.scratch?.base] : [],
    );
    const folder = SCRATCH;
    expect(scratches).toStrictEqual([
      [`${folder}/plan-12-scratch`, 'origin/main'],
      [`${folder}/plan-12-scratch-2`, 'issue-branch'],
      [`${folder}/plan-12-scratch`, 'origin/main'],
    ]);
    expect(b.git.calls.filter((call) => call.method === 'addWorktree')).toHaveLength(2);
  });

  it('[ADIR-20B] the same base again when the first scratch holds uncommitted changes: a fresh scratch is made and given, and a status read that fails also gives a fresh one (invalid, exceptional)', async () => {
    const dirty = bed({ git: { remote: { 'issue-12': 'b'.repeat(40) }, status: [' M a.ts'] } });
    const first = followUp(
      await answer(dirty, [{ kind: 'scratch-worktree', base: 'origin/main' }]),
    );
    const again = followUp(
      await answer(dirty, [{ kind: 'scratch-worktree', base: 'origin/main' }]),
    );
    const third = followUp(
      await answer(dirty, [{ kind: 'scratch-worktree', base: 'origin/main' }]),
    );
    expect(
      [first, again, third].map((out) =>
        out.cause.kind === 'inputs' ? out.cause.scratch?.path : '',
      ),
    ).toStrictEqual([
      `${SCRATCH}/plan-12-scratch`,
      `${SCRATCH}/plan-12-scratch-2`,
      `${SCRATCH}/plan-12-scratch-3`,
    ]);
    const failing = bed();
    await answer(failing, [{ kind: 'scratch-worktree', base: 'origin/main' }]);
    failing.git.failNext('status', 'fatal: not a work tree');
    const next = followUp(
      await answer(failing, [{ kind: 'scratch-worktree', base: 'origin/main' }]),
    );
    expect(next.cause.kind === 'inputs' ? next.cause.scratch?.path : '').toBe(
      `${SCRATCH}/plan-12-scratch-2`,
    );
  });

  it('[ADIR-20C] a later request for the same base reuses the fresh clean scratch that was made after a dirty one, and makes no third one (valid)', async () => {
    const b = bed();
    const dirtyAt = `${SCRATCH}/plan-12-scratch`;
    const dirty = fakeGit({ status: [' M a.ts'] });
    const git: FakeGit = {
      ...b.git,
      status: (cwd) => (cwd === dirtyAt ? dirty.status(cwd) : b.git.status(cwd)),
    };
    const context: RequestContext = { ...b.context, git };
    const ask = async (): Promise<string | undefined> => {
      const out = followUp(
        valueOf(
          await run(
            answerRequests(context, b.runOf, [{ kind: 'scratch-worktree', base: 'origin/main' }]),
          ),
        ),
      );
      return out.cause.kind === 'inputs' ? out.cause.scratch?.path : undefined;
    };
    expect(await ask()).toBe(dirtyAt);
    expect(await ask()).toBe(`${dirtyAt}-2`);
    expect(await ask()).toBe(`${dirtyAt}-2`);
    expect(b.git.calls.filter((call) => call.method === 'addWorktree')).toHaveLength(2);
  });

  it('[ADIR-21] an own-issue read that fails: the error goes to issue-<n>-r<round>.md and the first issue.md stays, and the failed request is listed', async () => {
    const b = bed({ state: 'plan' });
    b.files.texts.set(`${INPUTS}/issue.md`, 'the first inputs');
    b.tracker.failNext('issue', 'outage');
    const out = followUp(await answer(b, [{ kind: 'issue', number: ISSUE }]));
    expect(b.files.texts.get(`${INPUTS}/issue.md`)).toBe('the first inputs');
    expect(b.files.texts.get(`${INPUTS}/issue-12-r1.md`)).toContain('request failed');
    expect(
      out.cause.kind === 'inputs' ? out.cause.failed.map((item) => item.file) : [],
    ).toStrictEqual([`${SAMPLE_RUN_DIR}/inputs/issue-12-r1.md`]);
  });

  it('[ADIR-22] a pr request writes the checks of the PR with their state and link, as the first inputs do', async () => {
    const b = bed();
    await answer(b, [{ kind: 'pr', number: PULL }]);
    expect(names(b)).toContain('pr-41-checks.json');
    const checks = b.files.texts.get(`${INPUTS}/pr-41-checks.json`) ?? '';
    expect(checks).toContain('"name": "lint"');
    expect(checks).toContain('"state": "failure"');
    expect(b.files.texts.get(`${INPUTS}/pr-41.json`)).not.toContain('"checks"');
  });

  it('[ADIR-18] askedOf and requestFilesOf name every kind of request', () => {
    const requests: readonly InputRequest[] = [
      { kind: 'issue', number: 1 },
      { kind: 'pr', number: 2 },
      { kind: 'search', query: 'q' },
      { kind: 'failed-log', run: 3 },
      { kind: 'scratch-worktree', base: 'issue-branch' },
    ];
    expect(requests.map((request) => askedOf(request))).toStrictEqual([
      'issue 1',
      'pr 2',
      'search "q"',
      'failed-log 3',
      'scratch-worktree issue-branch',
    ]);
    expect(requests.map((request) => requestFilesOf(request, 2).length)).toStrictEqual([
      2, 5, 1, 1, 1,
    ]);
  });

  it('[ADIR-25] issue requests of one round are read side by side, at most four at once, and the files keep the order of the requests (valid)', async () => {
    const b = bed();
    const live = { now: 0, peak: 0 };
    const slow = {
      ...b.tracker,
      issue: (number: number) =>
        op<{ errors: TrackerError }>('slow-issue')(async (ctx) => {
          live.now += 1;
          live.peak = Math.max(live.peak, live.now);
          await ctx.sleep(5);
          live.now -= 1;
          return ctx.use(b.tracker.issue(number));
        }),
    };
    const requests: InputRequest[] = [
      { kind: 'issue', number: OTHER },
      { kind: 'pr', number: PULL },
      { kind: 'search', query: 'a' },
      { kind: 'issue', number: OTHER },
      { kind: 'issue', number: ISSUE },
    ];
    const out = followUp(
      await answer({ ...b, context: { ...b.context, tracker: slow } }, requests),
    );
    expect(live.peak).toBeGreaterThan(1);
    expect(live.peak).toBeLessThanOrEqual(4);
    expect(out.cause.kind === 'inputs' ? out.cause.asked : []).toStrictEqual(requests.map(askedOf));
    expect(names(b).slice(0, 2)).toStrictEqual(['issue-30.md', 'issue-30-comments.json']);
  });

  it('[ADIR-26] a scratch request runs in its own line beside the reads, and the asked list and the scratch of the follow-up are kept (valid)', async () => {
    const b = bed({ worktree: true });
    const requests: InputRequest[] = [
      { kind: 'issue', number: OTHER },
      { kind: 'scratch-worktree', base: 'origin/main' },
      { kind: 'search', query: 'a' },
    ];
    const out = followUp(await answer(b, requests));
    expect(out.cause.kind === 'inputs' ? out.cause.asked : []).toStrictEqual(requests.map(askedOf));
    expect(out.cause.kind === 'inputs' ? out.cause.scratch?.path : undefined).toContain(
      '/scratch/',
    );
    expect(names(b)).toContain('issue-30.md');
    expect(names(b)).toContain('search-1.json');
  });

  it('[ADIR-27] a stop in the serial line ends the round as stopped and writes no follow-up (exceptional)', async () => {
    const b = bed({
      worktree: true,
      onCall: (controller) => {
        controller.abort();
      },
    });
    const out = await answer(b, [
      { kind: 'issue', number: OTHER },
      { kind: 'scratch-worktree', base: 'origin/main' },
    ]);
    expect(out).toStrictEqual({ kind: 'stopped' });
  });

  it('[ADIR-28] the reviews and the inline review comments of a PR with huge bodies are cut like the other lists and stay under 200000 bytes (exceptional)', async () => {
    const big = 'x'.repeat(19_000);
    const reviews = Array.from({ length: 80 }, (_, at) => review(at + 1, big));
    const inline = Array.from({ length: 80 }, (_, at) => comment(at + 1, big));
    const pull = { ...pullOf({ number: PULL }), reviews, reviewComments: inline };
    const b = bed({ pull });
    await answer(b, [{ kind: 'pr', number: PULL }]);
    for (const name of ['pr-41-reviews.json', 'pr-41-review-comments.json']) {
      const text = b.files.texts.get(`${INPUTS}/${name}`) ?? '';
      expect(new TextEncoder().encode(text).length).toBeLessThan(200_000);
      expect(text).toContain('"truncated": true');
    }
  });

  it('[ADIR-29] a PR with a few short reviews keeps them whole with the list note (valid, regression)', async () => {
    const pull = { ...pullOf({ number: PULL }), reviews: [review(1, 'fine')] };
    const b = bed({ pull });
    await answer(b, [{ kind: 'pr', number: PULL }]);
    const text = b.files.texts.get(`${INPUTS}/pr-41-reviews.json`) ?? '';
    expect(text).toContain('"totalCount": 1');
    expect(text).toContain('"truncated": false');
    expect(text).toContain('fine');
  });

  it('[ADIR-30] a search for the merged PR of a branch: the file keeps the kind, the merged state and the branch of each row, and the follow-up says what a row holds (valid, regression)', async () => {
    const b = bed();
    const query = 'is:pr is:merged head:issue-391';
    const asked: string[] = [];
    const row = {
      number: 400,
      title: 'the fix',
      state: 'merged',
      labels: [],
      kind: 'pr',
      merged: true,
      draft: false,
      head: 'issue-391',
      base: 'main',
    };
    const tracker = {
      ...b.tracker,
      search: (text: string) =>
        op<{ errors: TrackerError }>('pr-search')(async (ctx) => {
          asked.push(text);
          await ctx.sleep(0);
          return [row];
        }),
    };
    const out = followUp(
      await answer({ ...b, context: { ...b.context, tracker } }, [{ kind: 'search', query }]),
    );
    expect(asked).toStrictEqual([query]);
    expect(JSON.parse(b.files.texts.get(`${INPUTS}/search-1.json`) ?? '')).toStrictEqual([row]);
    const files = out.cause.kind === 'inputs' ? out.cause.files : [];
    expect(files.map((file) => file.name)).toStrictEqual(['search-1.json']);
    expect(files[0]?.what).toContain('`kind` says `issue` or `pr`');
    expect(files[0]?.what).toContain('A PR row also has `merged`, `draft`, `head`');
    expect(files[0]?.what).toContain(`The query: "${query}".`);
    expect(out.cause.kind === 'inputs' ? out.cause.failed : undefined).toStrictEqual([]);
  });

  it('[ADIR-31] a search that fails gives the session the class and the reason in its file, and the follow-up lists it as failed (exceptional)', async () => {
    const b = bed();
    const reason =
      'search refused: the search reads only octo/repo: send the query without `repo:a/b`';
    const tracker = {
      ...b.tracker,
      search: () =>
        op<{ errors: TrackerError }>('failed-search')(async (ctx) => {
          await ctx.sleep(0);
          return ctx.fail(
            new TrackerError({
              message: reason,
              class: 'unrecognized',
              status: undefined,
              write: false,
            }),
          );
        }),
    };
    const out = followUp(
      await answer({ ...b, context: { ...b.context, tracker } }, [
        { kind: 'search', query: 'repo:a/b x' },
      ]),
    );
    expect(b.files.texts.get(`${INPUTS}/search-1.json`)).toBe(
      `request failed: unrecognized: ${reason}\n`,
    );
    expect(out.cause.kind === 'inputs' ? out.cause.failed : []).toStrictEqual([
      { asked: 'search "repo:a/b x"', file: `${INPUTS}/search-1.json` },
    ]);
    expect(out.cause.kind === 'inputs' ? out.cause.files : undefined).toStrictEqual([]);
  });
});
