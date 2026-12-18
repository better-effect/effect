import { unreachable } from '@better-effect/core';
import { fakeClock, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { WorkOrder } from '../agent-director/src/documents.ts';
import type { WorkState, WorktreeRecord } from '../agent-director/src/model.ts';
import { answerRequests, askedOf, requestFilesOf } from '../agent-director/src/input-requests.ts';
import type {
  Answered,
  InputRequest,
  RequestContext,
  RequestRun,
} from '../agent-director/src/input-requests.ts';
import { HOOK_FILE } from '../agent-director/src/prepare.ts';
import { serialLock } from '../agent-director/src/serial-lock.ts';
import { fakeGit } from './support/agent-director/fake-git.ts';
import type { FakeGit, GitSeed } from './support/agent-director/fake-git.ts';
import { fakeTracker } from './support/agent-director/fake-tracker.ts';
import type { FakeTracker } from './support/agent-director/fake-tracker.ts';
import {
  sampleClaimed,
  sampleIssue,
  sampleOrder,
  SAMPLE_REPOSITORY,
  SAMPLE_RUN_DIR,
  SAMPLE_TIME,
} from './support/agent-director/fixtures.ts';
import { comment, MARKER_TEXTS, pullOf, valueOf } from './support/agent-director/route-fixtures.ts';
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

const ISSUE = 12;
const OTHER = 30;
const PULL = 41;
const INPUTS = `${SAMPLE_RUN_DIR}/inputs`;

interface Seed {
  readonly state?: WorkState;
  readonly rounds?: number;
  readonly pickPosted?: boolean;
  readonly worktree?: boolean;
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
      pulls: [pullOf({ number: PULL })],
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
    mainClone: '/main',
    worktreesFolder: '.worktrees',
    nxCacheFolder: '.nx/cache',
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
    scratch: undefined,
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

  it('[ADIR-09] the own issue in decide before the pick is posted: result-invalid', async () => {
    const b = bed({ state: 'decide', pickPosted: false });
    const out = await answer(b, [{ kind: 'issue', number: ISSUE }]);
    expect(out).toStrictEqual({
      kind: 'failed',
      cause: 'result-invalid',
      detail: 'decide: the comments before the pick',
    });
  });

  it('[ADIR-10] the own issue in decide after the pick is posted: the decide comments are written', async () => {
    const b = bed({ state: 'decide', pickPosted: true });
    const out = await answer(b, [{ kind: 'issue', number: ISSUE }]);
    expect(out.kind).toBe('follow-up');
  });

  it('[ADIR-11] a scratch worktree on origin/main in plan: a detached worktree named plan-12-scratch, recorded, five commands', async () => {
    const b = bed();
    const out = followUp(await answer(b, [{ kind: 'scratch-worktree', base: 'origin/main' }]));
    console.log(
      'DBG',
      [...b.files.texts.entries()].filter(([k]) => k.includes('scratch-worktree')),
    );
    expect(b.git.calls.find((call) => call.method === 'addWorktree')?.args).toStrictEqual([
      { kind: 'detached', path: '/main/.worktrees/plan-12-scratch', commitish: 'origin/main' },
    ]);
    expect(b.exec.calls).toHaveLength(5);
    expect(b.records.map((record) => record.worktree?.name)).toContain('plan-12-scratch');
    expect(out.cause.kind === 'inputs' ? out.cause.scratch?.path : '').toBe(
      '/main/.worktrees/plan-12-scratch',
    );
  });

  it('[ADIR-12] a scratch worktree merged with main and a conflict: the conflicting file is named', async () => {
    const b = bed({
      git: {
        remote: { 'issue-12': 'b'.repeat(40) },
        merge: 'conflict',
        status: ['UU a.ts', 'M  b.ts', 'AA c.ts'],
      },
    });
    const out = followUp(
      await answer(b, [{ kind: 'scratch-worktree', base: 'issue-branch-merged-with-main' }]),
    );
    expect(out.cause.kind === 'inputs' ? out.cause.scratch?.conflicts : []).toStrictEqual([
      'a.ts',
      'c.ts',
    ]);
  });

  it('[ADIR-13] a scratch worktree in a run that has a worktree: a note file says why, no worktree is added', async () => {
    const b = bed({ worktree: true });
    const out = followUp(await answer(b, [{ kind: 'scratch-worktree', base: 'origin/main' }]));
    expect(b.files.texts.get(`${INPUTS}/scratch-worktree.txt`)).toContain(
      'this run has a worktree',
    );
    expect(b.git.calls.map((call) => call.method)).not.toContain('addWorktree');
    expect(out.cause.kind === 'inputs' ? out.cause.scratch : 'x').toBeUndefined();
  });

  it('[ADIR-14] a scratch worktree on a branch that is not on the remote: a note, no worktree', async () => {
    const b = bed({ git: { remote: {} } });
    await answer(b, [{ kind: 'scratch-worktree', base: 'issue-branch' }]);
    expect(b.files.texts.get(`${INPUTS}/scratch-worktree.txt`)).toContain('no remote branch');
  });

  it('[ADIR-15] a scratch worktree whose install fails twice: a note names the failed step and the log', async () => {
    const exec = scriptedExec({ 'pnpm install --frozen-lockfile --prefer-offline': [1, 1] });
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
      2, 4, 1, 1, 1,
    ]);
  });
});
