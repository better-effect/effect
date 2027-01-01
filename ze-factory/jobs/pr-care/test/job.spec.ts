import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import { cancellation } from '@better-effect/kernel/internal';
import { isArray } from '@better-effect/kernel/guards';
import type { BoardIssue, BoardPull, IssueSnapshot, TrackerComment } from '@better-effect/zf-model';
import type { PassPlan } from '@better-effect/zf-job-contract';
import { boardPull, jobPortsKit } from '@better-effect/zf-job-contract/testkit';
import {
  FAKE_TREE,
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
  fakeGit,
  fakeTracker,
  sampleIssue,
  samplePull,
} from '@better-effect/zf-testkit';
import type { FakeGit, FakeTracker, GitSeed } from '@better-effect/zf-testkit';
import { prCareJob } from '../src/job.ts';

const MAIN = 'f'.repeat(40);
const NOW = new Date(SAMPLE_TIME).toISOString();
const CONFIG = {
  processFolder: 'ai-sdlc',
  processEntry: 'AGENTS.md',
  jobsFolder: 'ze-factory/jobs',
};
const RIGHT = 'return-code-review';
const LIMITS = '- `stale-pr`: A PR is stale after 2 hours without activity.';
const hoursAgo = (hours: number): string => new Date(SAMPLE_TIME - hours * 3_600_000).toISOString();
const RULE =
  'Put `Closes #<n>` with an open issue alone on the first line of the body, or close the PR. Until then the runner gives this PR no work. Written by the job `pr-care` of the runner.';

const headOf = (pr: number): string => pr.toString(16).padStart(40, '0');

const branchOf = (pull: PullSeed): string =>
  pull.branch ?? `issue-${String(pull.issue ?? pull.number)}`;

interface PullSeed {
  readonly number: number;
  readonly body: string;
  readonly files?: readonly string[];
  readonly conflict?: readonly string[];
  readonly branch?: string;
  readonly trackerBody?: string;
  readonly trackerState?: 'open' | 'merged';
  readonly trackerHead?: string;
  readonly updatedAt?: string;
  readonly fork?: boolean;
  readonly failed?: string;
  readonly issue?: number;
  readonly checkStatus?: string;
  readonly noSignals?: boolean;
}

interface IssueSeed {
  readonly number: number;
  readonly labels?: readonly string[];
  readonly trackerLabels?: readonly string[];
  readonly state?: 'open' | 'closed';
  readonly offBoard?: boolean;
  readonly trackerState?: 'open' | 'closed';
  readonly body?: string;
  readonly trackerBody?: string;
}

interface Seed {
  readonly pulls: readonly PullSeed[];
  readonly issues?: readonly IssueSeed[];
  readonly comments?: Readonly<Record<number, readonly TrackerComment[]>>;
  readonly refs?: readonly string[];
  readonly rights?: readonly string[];
  readonly gitSeed?: GitSeed;
  readonly limits?: string;
}

function commentOf(body: string): TrackerComment {
  return {
    id: 1,
    url: `https://github.com/${SAMPLE_REPOSITORY}/issues/7#issuecomment-1`,
    author: 'octo',
    createdAt: NOW,
    updatedAt: NOW,
    body,
    trusted: true,
  };
}

const signalsOf = (pull: PullSeed) => ({
  failed: pull.failed !== undefined,
  running: false,
  approved: false,
  conflict: pull.conflict !== undefined,
});

function rig(seed: Seed) {
  const kit = jobPortsKit({
    job: 'pr-care',
    rights: seed.rights ?? [RIGHT],
    config: CONFIG,
    limitsText: seed.limits ?? LIMITS,
  });
  const issues = seed.issues ?? [];
  const snapshots: readonly IssueSnapshot[] = issues.map((issue) =>
    sampleIssue({
      number: issue.number,
      labels: issue.trackerLabels ?? issue.labels ?? ['stage:code-review'],
      state: issue.trackerState ?? issue.state ?? 'open',
      body: issue.trackerBody ?? issue.body ?? '',
    }),
  );
  const tracker: FakeTracker = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      issues: snapshots,
      pulls: seed.pulls.map((pull) =>
        samplePull(pull.number, {
          body: pull.trackerBody ?? pull.body,
          state: pull.trackerState ?? 'open',
          headSha: pull.trackerHead ?? headOf(pull.number),
          branch: branchOf(pull),
          checks:
            pull.failed === undefined
              ? []
              : [
                  {
                    name: pull.failed,
                    status: pull.checkStatus ?? 'failure',
                    link: 'https://github.com/o/r',
                    runId: 1,
                  },
                ],
        }),
      ),
      ...(seed.comments === undefined ? {} : { comments: seed.comments }),
      ...(seed.refs === undefined ? {} : { refs: seed.refs }),
    },
    kit.clock,
  );
  const git: FakeGit = fakeGit({
    remote: { 'origin/main': MAIN },
    mergeChecks: Object.fromEntries(
      seed.pulls.flatMap((pull) =>
        pull.conflict === undefined
          ? []
          : [
              [
                `origin/main|${headOf(pull.number)}`,
                {
                  kind: 'conflict' as const,
                  tree: FAKE_TREE,
                  files: pull.conflict,
                },
              ],
            ],
      ),
    ),
    changedBy: Object.fromEntries(
      seed.pulls.map((pull) => [`origin/main..${FAKE_TREE}`, pull.files ?? ['src/a.ts']]),
    ),
    ...seed.gitSeed,
  });
  kit.board.pulls = seed.pulls.map((pull): BoardPull => ({
    ...boardPull(pull.number, pull.issue ?? pull.number),
    branch: branchOf(pull),
    headSha: headOf(pull.number),
    body: pull.body,
    updatedAt: pull.updatedAt ?? NOW,
    sameRepository: pull.fork !== true,
    baseBranch: 'main',
    ...(pull.noSignals === true ? {} : { signals: signalsOf(pull) }),
  }));
  kit.board.issues = issues
    .filter((issue) => issue.state !== 'closed' && issue.offBoard !== true)
    .map((issue): BoardIssue => ({
      number: issue.number,
      title: 'An item',
      labels: issue.labels ?? ['stage:code-review'],
      createdAt: NOW,
      updatedAt: NOW,
      body: issue.body ?? '',
      blockedBy: 0,
      blocking: 0,
    }));
  const ports = { ...kit.ports, tracker, git };
  return { ...kit, ports, tracker, git };
}

type Rig = ReturnType<typeof rig>;

async function passOf(r: Rig, pass = r.pass): Promise<PassPlan> {
  const done = await run(prCareJob.prepare(r.ports, pass), {});
  if (done.kind !== 'ok') return panic(new Error(`the pass ended ${done.kind}`));
  return done.value;
}

interface Row {
  readonly number: number;
  readonly issue?: number;
  readonly stage?: string;
  readonly facts: readonly string[];
}

const isRows = (value: unknown): value is readonly Row[] => isArray(value);

function rowsOf(plan: PassPlan): readonly Row[] {
  if (plan.kind !== 'done') return panic(plan);
  const [file] = plan.files ?? [];
  expect(file?.name).toBe('pulls.json');
  return isRows(file?.value) ? file.value : panic(file);
}

const summary = (plan: PassPlan): string => (plan.kind === 'done' ? plan.summary : '');

const rowFor = (plan: PassPlan, pr: number): Row | undefined =>
  rowsOf(plan).find((row) => row.number === pr);

const WRITES = Object.freeze([
  'postComment',
  'editComment',
  'deleteComment',
  'swapLabel',
  'addLabel',
  'removeLabel',
  'labelPull',
  'closeIssue',
  'fileIssue',
  'editIssueBody',
  'editPullBody',
  'openPull',
  'queuePull',
  'enqueuePull',
  'convertToDraft',
  'markReady',
  'updateBranch',
  'postReview',
  'setVerdictStatus',
  'assign',
  'createRef',
  'deleteRef',
  'addSubIssue',
  'addDependency',
  'removeDependency',
  'rerunVerdict',
  'rerunFailedJobs',
  'dismissReview',
]);

const writesOf = (tracker: FakeTracker) =>
  tracker.calls
    .filter((call) => WRITES.includes(call.method))
    .map((call) => ({ method: call.method, args: call.args }));

const linesOf = (tracker: FakeTracker, n: number): readonly (readonly string[])[] =>
  tracker.commentsOf(n).map((comment) => comment.body.split('\n').filter((line) => line !== ''));

const conflictMarker = (pr: number, files: string): readonly string[] => [
  'MERGE CONFLICT',
  `Head: ${headOf(pr)}`,
  `Main: ${MAIN}`,
  `Files: ${files}`,
  'Row: code-conflict',
  'Written by the job `pr-care` of the runner.',
];

const CONFLICTED_PULL: PullSeed = {
  number: 70,
  issue: 7,
  body: 'Closes #7',
  conflict: ['src/a.ts', 'src/b.ts'],
};

const conflicted: Seed = {
  pulls: [CONFLICTED_PULL],
  issues: [{ number: 7 }],
};

const LOST = 'This PR has no open issue: its body has no closing line.';
const BAD_FORM = 'The runner cannot read the issue of this PR: its closing line has another form.';

describe('the job pr-care: unit tests generated from this BDD description: Given the open PRs and the open issues, When a pass runs, Then a lost PR gets one comment, a conflict in code review goes back to green with the marker MERGE CONFLICT when the right is on, a process PR gets no write, a second pass writes nothing, and every PR with a fact stands on the list', () => {
  it('[PCJ-01] a body with no issue gets one comment and a row on the list (valid)', async () => {
    const r = rig({ pulls: [{ number: 10, body: 'Adds the thing.' }] });
    const plan = await passOf(r);
    expect(linesOf(r.tracker, 10)).toStrictEqual([[LOST, RULE]]);
    expect(rowFor(plan, 10)?.facts).toStrictEqual(['no-issue']);
    expect(summary(plan)).toContain('1 lost');
    expect(r.log.events.filter((e) => e.event === 'pr-care-list')).toHaveLength(1);
    const many = rig({
      pulls: [
        ...[6, 7, 8, 9].map((issue) => ({
          number: issue * 10,
          issue,
          body: `Closes #${String(issue)}`,
          conflict: ['src/a.ts'],
        })),
        { number: 11, body: 'Text.' },
        { number: 12, body: 'Text.' },
      ],
      issues: [{ number: 6, labels: ['stage:merge'] }, { number: 7 }, { number: 8 }, { number: 9 }],
    });
    await passOf(many);
    const [event] = many.log.events.filter((e) => e.event === 'pr-care-list');
    expect(Object.values(event?.detail ?? {})).toContain(3);
  });

  it('[PCJ-02] a PR of a closed issue gets one comment that names it, as #4490 (valid)', async () => {
    const r = rig({
      pulls: [{ number: 4490, body: 'Closes #2910' }],
      issues: [{ number: 2910, state: 'closed' }],
    });
    const plan = await passOf(r);
    expect(linesOf(r.tracker, 4490)).toStrictEqual([
      ['The issue of this PR is #2910, and #2910 is closed.', RULE],
    ]);
    expect(rowFor(plan, 4490)?.facts).toStrictEqual(['not-open']);
  });

  it('[PCJ-03] a process PR with no issue gets no comment and stands on the list, as #3560 (invalid)', async () => {
    const r = rig({ pulls: [{ number: 3560, body: 'Text.', files: ['ai-sdlc/tasks/a.md'] }] });
    const plan = await passOf(r);
    expect(writesOf(r.tracker)).toStrictEqual([]);
    expect(rowFor(plan, 3560)?.facts).toContain('process');
    const fork = rig({ pulls: [{ number: 20, body: 'Text.', fork: true }] });
    await passOf(fork);
    expect(writesOf(fork.tracker)).toStrictEqual([]);
    for (const guard of [{ fork: true }, { branch: 'sync/specs' }]) {
      for (const body of ['Text.', 'Closes #2910']) {
        const kept = rig({
          pulls: [{ number: 20, body, ...guard }],
          issues: [{ number: 2910, state: 'closed' }],
        });
        await passOf(kept);
        expect(writesOf(kept.tracker)).toStrictEqual([]);
      }
    }
    const closed = rig({
      pulls: [{ number: 3560, body: 'Closes #2910', files: ['AGENTS.md'] }],
      issues: [{ number: 2910, state: 'closed' }],
    });
    await passOf(closed);
    expect(writesOf(closed.tracker)).toStrictEqual([]);
  });

  it('[PCJ-16] another form of the closing line gets the comment about the form, and a sync PR gets none (valid, invalid)', async () => {
    const r = rig({
      pulls: [
        { number: 11, body: 'Closes #5. Refs #6.' },
        { number: 12, body: 'Text\nCloses #5\nCloses #6' },
        {
          number: 5275,
          body: 'Closes #5274. Refs #5273.',
          branch: 'sync/specs',
        },
      ],
    });
    const plan = await passOf(r);
    for (const pr of [11, 12]) {
      expect(linesOf(r.tracker, pr)).toStrictEqual([[BAD_FORM, RULE]]);
      expect(rowFor(plan, pr)?.facts).toContain('other-form');
    }
    expect(linesOf(r.tracker, 5275)).toStrictEqual([]);
    expect(rowFor(plan, 5275)?.facts).toContain('sync');
  });

  it('[PCJ-17] a PR that merged or changed its body between the board and the fresh read gets no comment (exceptional)', async () => {
    const r = rig({
      pulls: [
        { number: 13, body: 'Text.', trackerState: 'merged' },
        { number: 14, body: 'Text.', trackerBody: 'Closes #9' },
        { number: 16, body: 'Closes #2910' },
      ],
      issues: [{ number: 2910, offBoard: true }],
    });
    await passOf(r);
    expect(writesOf(r.tracker)).toStrictEqual([]);
    expect(r.tracker.calls.filter((call) => call.method === 'pullLabels')).toHaveLength(3);
  });

  it('[PCJ-18] a claim ref with no CLAIM marker in the fresh read stops the marker and the swap (exceptional)', async () => {
    const r = rig({ ...conflicted, refs: ['claim/code-review-7'] });
    await passOf(r);
    expect(writesOf(r.tracker)).toStrictEqual([]);
    expect(r.tracker.labelsOf(7)).toStrictEqual(['stage:code-review']);
  });

  it('[PCJ-19] a claim ref that comes between the marker and the swap stops the swap, and the next pass swaps and posts none (exceptional)', async () => {
    const r = rig(conflicted);
    const made: Promise<unknown>[] = [];
    r.tracker.before('postComment', () => {
      made.push(r.tracker.createRef('claim/code-review-7', MAIN)({}));
    });
    await passOf(r);
    await Promise.all(made);
    expect(r.tracker.commentsOf(7)).toHaveLength(1);
    expect(r.tracker.labelsOf(7)).toStrictEqual(['stage:code-review']);
    await r.tracker.deleteRef('claim/code-review-7')({});
    await passOf(r);
    expect(r.tracker.commentsOf(7)).toHaveLength(1);
    expect(r.tracker.labelsOf(7)).toStrictEqual(['stage:green']);
  });

  it('[PCJ-20] the job asks for the files of the merge tree and never for a merge base (valid)', async () => {
    const r = rig(conflicted);
    await passOf(r);
    const reads = r.git.calls.map((call) => call.method);
    expect(reads.indexOf('fetch')).toBeGreaterThanOrEqual(0);
    expect(reads.indexOf('fetch')).toBeLessThan(reads.indexOf('mergeCheck'));
    const checked = r.git.calls.filter((call) => call.method === 'mergeCheck');
    expect(checked.map((call) => call.args)).toContainEqual(['origin/main', headOf(70)]);
    const asked = r.git.calls.filter((call) => call.method === 'changedFiles');
    expect(asked.map((call) => call.args)).toContainEqual(['origin/main', FAKE_TREE, []]);
    expect(r.git.calls.filter((call) => call.method === 'mergeBase')).toStrictEqual([]);
  });

  it('[PCJ-21] a PR that changes only a page of a job package gets no write, and the same PRs with its code do (invalid, valid)', async () => {
    const seed = (file: string): Seed => ({
      pulls: [
        { number: 70, issue: 7, body: 'Closes #7', conflict: ['src/a.ts'], files: [file] },
        { number: 8, body: 'Text.', files: [file] },
      ],
      issues: [{ number: 7 }],
      gitSeed: { changedBy: { [`origin/main..${FAKE_TREE}`]: [file] } },
    });
    const page = rig(seed('ze-factory/jobs/heal/docs/task.md'));
    const plan = await passOf(page);
    expect(writesOf(page.tracker)).toStrictEqual([]);
    expect(rowFor(plan, 70)?.facts).toContain('process');
    expect(rowFor(plan, 8)?.facts).toContain('process');
    const code = rig(seed('ze-factory/jobs/heal/src/job.ts'));
    await passOf(code);
    expect(linesOf(code.tracker, 7)).toHaveLength(1);
    expect(linesOf(code.tracker, 8)).toStrictEqual([[LOST, RULE]]);
    expect(code.tracker.labelsOf(7)).toStrictEqual(['stage:green']);
  });

  it('[PCJ-04] an issue that cannot be read gets no comment and the row says not read (exceptional)', async () => {
    const r = rig({
      pulls: [{ number: 15, body: 'Closes #2910' }],
      issues: [{ number: 2910, state: 'closed' }],
    });
    r.tracker.failNext('issue', 'outage');
    const plan = await passOf(r);
    expect(writesOf(r.tracker)).toStrictEqual([]);
    expect(rowFor(plan, 15)?.facts).toContain('not-read');
  });

  it('[PCJ-05] a PR whose files cannot be read is handled as a process PR (exceptional)', async () => {
    for (const seed of [conflicted, { pulls: [{ number: 70, body: 'Text.' }] }]) {
      const r = rig(seed);
      r.git.failNext('changedFiles', 'no such tree');
      const plan = await passOf(r);
      expect(writesOf(r.tracker)).toStrictEqual([]);
      expect(rowFor(plan, 70)?.facts).toContain('not-read');
    }
  });

  it('[PCJ-06] a conflict in code review posts the marker with head, main and files and then swaps the label, as #2757 (valid)', async () => {
    const r = rig(conflicted);
    const plan = await passOf(r);
    expect(linesOf(r.tracker, 7)).toStrictEqual([conflictMarker(70, 'src/a.ts, src/b.ts')]);
    expect(writesOf(r.tracker).map((write) => write.method)).toStrictEqual([
      'postComment',
      'swapLabel',
    ]);
    expect(r.tracker.labelsOf(7)).toStrictEqual(['stage:green']);
    expect(rowFor(plan, 70)).toMatchObject({
      number: 70,
      issue: 7,
      stage: 'code-review',
      facts: ['conflict'],
      since: NOW,
    });
    expect(summary(plan)).toContain('1 returned');
  });

  it('[PCJ-07] with the right off the conflict stands on the list and nothing is written (invalid)', async () => {
    const r = rig({ ...conflicted, rights: [] });
    const plan = await passOf(r);
    expect(writesOf(r.tracker)).toStrictEqual([]);
    expect(rowFor(plan, 70)?.facts).toStrictEqual(['conflict']);
  });

  it('[PCJ-08] a second pass writes nothing (valid)', async () => {
    const r = rig({
      pulls: [
        ...conflicted.pulls,
        { number: 10, body: 'Text.' },
        { number: 11, body: 'Closes #5. Refs #6.' },
        { number: 12, body: 'Closes #2910' },
        { number: 80, issue: 8, body: 'Closes #8', conflict: ['src/a.ts'] },
        { number: 90, issue: 9, body: 'Closes #9', failed: 'Unit tests' },
      ],
      issues: [
        { number: 7 },
        { number: 8, labels: ['stage:plan'] },
        { number: 9, labels: ['stage:plan'] },
        { number: 2910, state: 'closed' },
      ],
    });
    const moved = await passOf(r);
    const first = writesOf(r.tracker);
    expect(first).toHaveLength(7);
    expect(summary(moved)).toContain('3 returned');
    const again = await passOf(r);
    expect(writesOf(r.tracker)).toStrictEqual(first);
    expect(summary(again)).toContain('0 returned');
  });

  it('[PCJ-09] after a cut between the marker and the swap the next pass swaps and posts no marker, and a marker of an older head counts for nothing (exceptional, valid)', async () => {
    const marker = conflictMarker(70, 'src/a.ts, src/b.ts').join('\n');
    const r = rig({ ...conflicted, comments: { 7: [commentOf(marker)] } });
    await passOf(r);
    expect(r.tracker.commentsOf(7)).toHaveLength(1);
    expect(r.tracker.labelsOf(7)).toStrictEqual(['stage:green']);
    const older = conflictMarker(69, 'src/a.ts, src/b.ts').join('\n');
    const next = rig({ ...conflicted, comments: { 7: [commentOf(older)] } });
    await passOf(next);
    expect(linesOf(next.tracker, 7).at(-1)).toStrictEqual(conflictMarker(70, 'src/a.ts, src/b.ts'));
    expect(next.tracker.commentsOf(7)).toHaveLength(2);
    const red = (head: number): string => `CI RED Unit tests\nHead: ${headOf(head)}`;
    for (const { head, comments } of [
      { head: 70, comments: 1 },
      { head: 69, comments: 2 },
    ]) {
      const cut = rig({
        pulls: [{ number: 70, issue: 7, body: 'Closes #7', failed: 'Unit tests' }],
        issues: [{ number: 7, labels: ['stage:plan-review'] }],
        comments: { 7: [commentOf(red(head))] },
      });
      await passOf(cut);
      expect(cut.tracker.commentsOf(7)).toHaveLength(comments);
      expect(cut.tracker.labelsOf(7)).toStrictEqual(['stage:plan']);
    }
  });

  it('[PCJ-10] a new head, a new stage or a new claim in the fresh read writes nothing (exceptional)', async () => {
    const claim = commentOf(
      `CLAIM stage=code-review worker=w model=m lease-until=${new Date(SAMPLE_TIME + 3_600_000).toISOString()} step=review head=none run=w@20261221T100000Z`,
    );
    const seeds: readonly Seed[] = [
      {
        pulls: [{ ...CONFLICTED_PULL, trackerHead: 'e'.repeat(40) }],
        issues: conflicted.issues ?? [],
      },
      {
        pulls: conflicted.pulls,
        issues: [{ number: 7, trackerLabels: ['stage:green'] }],
      },
      ...['wait:owner', 'system-change', 'kind:person-built', 'stage:green'].map((label) => ({
        pulls: conflicted.pulls,
        issues: [{ number: 7, trackerLabels: ['stage:code-review', label] }],
      })),
      { pulls: conflicted.pulls, issues: [{ number: 7, trackerState: 'closed' as const }] },
      {
        pulls: [{ ...CONFLICTED_PULL, trackerState: 'merged' }],
        issues: conflicted.issues ?? [],
      },
      {
        pulls: [{ ...CONFLICTED_PULL, trackerBody: 'Closes #8' }],
        issues: conflicted.issues ?? [],
      },
    ];
    for (const seed of seeds) {
      const r = rig(seed);
      await passOf(r);
      expect(writesOf(r.tracker)).toStrictEqual([]);
    }
    const late = rig(conflicted);
    late.tracker.before('issue', () => {
      late.tracker.addComment(7, claim);
    });
    await passOf(late);
    expect(writesOf(late.tracker)).toStrictEqual([]);
    const planned = rig({
      ...conflicted,
      issues: [{ number: 7, labels: ['stage:plan-review'], trackerBody: '### src/a.ts src/b.ts' }],
      comments: {
        7: [
          commentOf('MERGE CONFLICT'),
          {
            ...commentOf('PLAN READY round=2 planner=cloud/p model=m'),
            id: 2,
            createdAt: new Date(SAMPLE_TIME + 1000).toISOString(),
          },
        ],
      },
    });
    await passOf(planned);
    expect(writesOf(planned.tracker)).toStrictEqual([]);
    const green = rig({
      pulls: [
        { number: 70, issue: 7, body: 'Closes #7', failed: 'Unit tests' },
        {
          number: 71,
          body: 'Closes #7',
          failed: 'Unit tests',
          checkStatus: 'success',
          trackerHead: headOf(70),
        },
      ],
      issues: [{ number: 7, labels: ['stage:plan-review'] }],
    });
    green.board.pulls = green.board.pulls.filter((pull) => pull.number === 70);
    let reads = 0;
    const { tracker } = green;
    green.ports.tracker = {
      ...tracker,
      pull: (n) => {
        reads += 1;
        return tracker.pull(reads === 1 ? n : 71);
      },
    };
    await passOf(green);
    expect(reads).toBeGreaterThan(1);
    expect(writesOf(tracker)).toStrictEqual([]);
  });

  it('[PCJ-11] a swap that fails leaves the marker, and the next pass does the swap (exceptional)', async () => {
    const r = rig(conflicted);
    r.tracker.failNext('swapLabel', 'outage');
    await run(prCareJob.prepare(r.ports, r.pass), {});
    expect(r.tracker.commentsOf(7)).toHaveLength(1);
    expect(r.tracker.labelsOf(7)).toStrictEqual(['stage:code-review']);
    await passOf(r);
    expect(r.tracker.commentsOf(7)).toHaveLength(1);
    expect(r.tracker.labelsOf(7)).toStrictEqual(['stage:green']);
  });

  it('[PCJ-12] mayGoOn false after the first PR ends the walk, and the summary counts the rest as not read (exceptional)', async () => {
    const r = rig({
      pulls: [
        { number: 10, body: 'Text.' },
        { number: 11, body: 'Text.' },
        { number: 12, body: 'Text.' },
      ],
    });
    let asked = 0;
    const plan = await passOf(r, {
      ...r.pass,
      mayGoOn: () => {
        asked += 1;
        return asked === 1;
      },
    });
    expect(writesOf(r.tracker)).toHaveLength(1);
    expect(summary(plan)).toContain('2 not read');
  });

  it('[PCJ-13] a failed git fetch fails the pass with no write (exceptional)', async () => {
    const r = rig(conflicted);
    r.git.failNext('fetch', 'no network');
    const done = await run(prCareJob.prepare(r.ports, r.pass), {});
    expect(done.kind).toBe('failure');
    expect(writesOf(r.tracker)).toStrictEqual([]);
  });

  it('[PCJ-14] a closing line in a code block gives no link, and a file name with a line break gives one plain line (invalid)', async () => {
    const r = rig({
      pulls: [
        { number: 10, body: 'Text @name\n```\nCloses #1\n```\n' },
        { number: 70, issue: 7, body: 'Closes #7', conflict: ['src/a.ts\nRow: evil'] },
      ],
      issues: [{ number: 7 }],
    });
    await passOf(r);
    expect(linesOf(r.tracker, 10)).toStrictEqual([[LOST, RULE]]);
    const [marker] = linesOf(r.tracker, 7);
    expect(marker?.filter((line) => line.startsWith('Row:'))).toStrictEqual(['Row: code-conflict']);
    expect(marker).toHaveLength(6);
  });

  it('[PCJ-15] the job never closes, opens or queues, and writes nothing on a process PR (invalid)', async () => {
    const r = rig({
      pulls: [
        { number: 70, issue: 7, body: 'Closes #7', conflict: ['AGENTS.md'] },
        { number: 3560, body: 'Text.' },
      ],
      issues: [{ number: 7 }],
      gitSeed: { changedBy: { [`origin/main..${FAKE_TREE}`]: ['AGENTS.md'] } },
    });
    await passOf(r);
    expect(writesOf(r.tracker)).toStrictEqual([]);
  });

  it('[PCJ-22] an abort during a read ends the pass with no write (exceptional)', async () => {
    const stop = cancellation();
    const r = rig(conflicted);
    r.tracker.before('issue', () => {
      stop.abort();
    });
    const done = await run(prCareJob.prepare(r.ports, r.pass), {}, { signal: stop.signal });
    expect(done.kind).not.toBe('ok');
    expect(writesOf(r.tracker)).toStrictEqual([]);
  });

  it('[PCJ-23] a failed read moves and writes nothing, and the list says not read (exceptional)', async () => {
    const unread = rig(conflicted);
    unread.git.failNext('mergeCheck', 'bad object');
    const listed = await passOf(unread);
    expect(writesOf(unread.tracker)).toStrictEqual([]);
    expect(rowFor(listed, 70)?.facts).toContain('not-read');
    for (const method of ['issue', 'comments', 'pull', 'claimRefs'] as const) {
      const r = rig(conflicted);
      r.tracker.failNext(method, 'outage');
      const plan = await passOf(r);
      expect(writesOf(r.tracker)).toStrictEqual([]);
      expect(rowFor(plan, 70)?.facts).toContain('not-read');
    }
    const second = rig(conflicted);
    second.tracker.before('postComment', () => {
      second.tracker.failNext('claimRefs', 'outage');
    });
    const cut = await passOf(second);
    expect(second.tracker.commentsOf(7)).toHaveLength(1);
    expect(second.tracker.labelsOf(7)).toStrictEqual(['stage:code-review']);
    expect(rowFor(cut, 70)?.facts).toContain('not-read');
    for (const method of ['pullLabels', 'comments'] as const) {
      const lost = rig({ pulls: [{ number: 10, body: 'Text.' }] });
      lost.tracker.failNext(method, 'outage');
      const plan = await passOf(lost);
      expect(writesOf(lost.tracker)).toStrictEqual([]);
      expect(rowFor(plan, 10)?.facts).toContain('not-read');
    }
    const checks = rig({
      pulls: [{ number: 70, issue: 7, body: 'Closes #7', failed: 'Unit tests' }],
      issues: [{ number: 7, labels: ['stage:plan-review'] }],
    });
    checks.tracker.failNext('pull', 'outage');
    const plan = await passOf(checks);
    expect(writesOf(checks.tracker)).toStrictEqual([]);
    expect(rowFor(plan, 70)?.facts).toContain('not-read');
  });

  it('[PCJ-24] a broken PR in plan review, red review or plan gets its marker with no right, and only a review stage swaps the label (valid)', async () => {
    const cases = [
      { stage: 'plan-review', after: 'stage:plan' },
      { stage: 'red-review', after: 'stage:red' },
      { stage: 'plan', after: 'stage:plan' },
    ];
    for (const { stage, after } of cases) {
      const r = rig({
        pulls: [{ number: 70, issue: 7, body: 'Closes #7', conflict: ['src/a.ts'] }],
        issues: [{ number: 7, labels: [`stage:${stage}`] }],
        rights: [],
      });
      await passOf(r);
      expect(linesOf(r.tracker, 7)).toStrictEqual([
        [
          'MERGE CONFLICT',
          `Head: ${headOf(70)}`,
          `Main: ${MAIN}`,
          'Files: src/a.ts',
          'Row: broken-pr-return',
          'Written by the job `pr-care` of the runner.',
        ],
      ]);
      expect(r.tracker.labelsOf(7)).toStrictEqual([after]);
      expect(writesOf(r.tracker).map((write) => write.method)).toStrictEqual(
        stage === 'plan' ? ['postComment'] : ['postComment', 'swapLabel'],
      );
    }
    const failed = rig({
      pulls: [{ number: 70, issue: 7, body: 'Closes #7', failed: 'Unit tests' }],
      issues: [{ number: 7, labels: ['stage:plan-review'] }],
      rights: [],
    });
    const plan = await passOf(failed);
    const [marker] = linesOf(failed.tracker, 7);
    expect(marker?.[0]).toBe('CI RED Unit tests');
    expect(marker).toContain(`Head: ${headOf(70)}`);
    expect(marker).toContain('Row: broken-pr-return');
    expect(failed.tracker.labelsOf(7)).toStrictEqual(['stage:plan']);
    expect(rowFor(plan, 70)?.facts).toStrictEqual(['failed-check']);
    for (const stage of ['plan', 'plan-review']) {
      const unsignalled = rig({
        pulls: [{ number: 70, issue: 7, body: 'Closes #7', failed: 'Unit tests', noSignals: true }],
        issues: [{ number: 7, labels: [`stage:${stage}`] }],
      });
      await passOf(unsignalled);
      expect(linesOf(unsignalled.tracker, 7).map((lines) => lines[0])).toStrictEqual([
        'CI RED Unit tests',
      ]);
    }
    const two = rig(conflicted);
    const added: Promise<unknown>[] = [];
    two.tracker.before('swapLabel', () => {
      added.push(two.tracker.addLabel(7, 'stage:red')({}));
    });
    await passOf(two);
    await Promise.all(added);
    const [logged] = two.log.events.filter((e) => e.event === 'pr-care-conflict');
    expect(logged?.issue).toBe(7);
    expect(two.tracker.labelsOf(7).toSorted()).toStrictEqual(['stage:green', 'stage:red']);
  });

  it('[PCJ-25] the process PRs stand oldest first on the list (valid)', async () => {
    const files = ['AGENTS.md'];
    const r = rig({
      pulls: [
        { number: 30, body: 'Text.', updatedAt: hoursAgo(1) },
        { number: 31, body: 'Text.', updatedAt: hoursAgo(5) },
        { number: 32, body: 'Text.', updatedAt: hoursAgo(3) },
      ],
      gitSeed: { changedBy: { [`origin/main..${FAKE_TREE}`]: files } },
    });
    const plan = await passOf(r);
    expect(rowsOf(plan).map((row) => row.number)).toStrictEqual([31, 32, 30]);
  });

  it('[PCJ-26] a PR with no activity for more than the stale-pr time is stale, and an item with wait:owner is listed and not moved (valid, invalid)', async () => {
    const r = rig({
      pulls: [
        { number: 70, issue: 7, body: 'Closes #7', conflict: ['src/a.ts'], updatedAt: hoursAgo(3) },
        { number: 80, issue: 8, body: 'Closes #8', updatedAt: hoursAgo(1) },
      ],
      issues: [{ number: 7, labels: ['stage:code-review', 'wait:owner'] }, { number: 8 }],
    });
    const plan = await passOf(r);
    expect(writesOf(r.tracker)).toStrictEqual([]);
    expect(rowFor(plan, 70)?.facts.toSorted()).toStrictEqual([
      'conflict',
      'stale',
      'waits-for-owner',
    ]);
    expect(rowFor(plan, 80)).toBeUndefined();
    expect(summary(plan)).toContain('1 stale');
    const slow = rig({
      pulls: [
        { number: 10, body: 'Text.', updatedAt: hoursAgo(3) },
        { number: 11, body: 'Text.', updatedAt: hoursAgo(6) },
      ],
      limits: '- `stale-pr`: A PR is stale after 5 hours without activity.',
    });
    const later = await passOf(slow);
    expect(rowFor(later, 10)?.facts).toStrictEqual(['no-issue']);
    expect(rowFor(later, 11)?.facts).toContain('stale');
  });

  it('[PCJ-27] one pass moves at most ten items, in the order code review, red review, plan review, plan (valid, exceptional)', async () => {
    const seedOf = (stages: readonly string[]): Seed => ({
      pulls: stages.map((_, at) => ({
        number: 200 + at,
        issue: 100 + at,
        body: `Closes #${String(100 + at)}`,
        conflict: ['src/a.ts'],
      })),
      issues: stages.map((stage, at) => ({ number: 100 + at, labels: [`stage:${stage}`] })),
    });
    const full = (first: readonly string[]): readonly string[] => [
      ...first,
      ...Array.from({ length: 11 - first.length }, () => 'code-review'),
    ];
    for (const first of [
      ['plan', 'plan-review', 'red-review'],
      ['plan-review', 'red-review'],
      ['red-review'],
    ]) {
      const r = rig(seedOf(full(first)));
      const plan = await passOf(r);
      expect(summary(plan)).toContain('10 returned');
      const marked = first.map((_, at) => r.tracker.commentsOf(100 + at).length);
      expect(marked).toStrictEqual(first.map((_, at) => (at === 0 ? 0 : 1)));
    }
    const r = rig(seedOf(full([])));
    await passOf(r);
    expect(writesOf(r.tracker).filter((write) => write.method === 'swapLabel')).toHaveLength(10);
    expect(writesOf(r.tracker)).toHaveLength(20);
    const next = await passOf(r);
    expect(summary(next)).toContain('1 returned');
    expect(writesOf(r.tracker)).toHaveLength(22);
  });

  it('[PCJ-28] the marker names at most twenty files (exceptional)', async () => {
    const files = Array.from({ length: 21 }, (_, at) => `src/f${String(at)}.ts`);
    const r = rig({
      pulls: [{ number: 70, issue: 7, body: 'Closes #7', conflict: files }],
      issues: [{ number: 7 }],
    });
    await passOf(r);
    expect(linesOf(r.tracker, 7)).toStrictEqual([
      conflictMarker(70, files.slice(0, 20).join(', ')),
    ]);
  });
});

describe('the job pr-care: unit tests generated from this BDD description: Given a PR that the job must not return twice, cannot read or finds with a second PR of its issue, When a pass runs, Then nothing moves, and the list and the summary say why', () => {
  it('[PCJ-29] two open PRs of one issue are listed and not moved, and a PR of a stranger does not count (invalid, valid)', async () => {
    const second = { number: 71, issue: 7, body: 'Closes #7', branch: 'issue-7-new' };
    const r = rig({ ...conflicted, pulls: [CONFLICTED_PULL, second] });
    const plan = await passOf(r);
    expect(writesOf(r.tracker)).toStrictEqual([]);
    expect(rowFor(plan, 70)?.facts).toContain('more-pulls');
    expect(rowFor(plan, 71)?.facts).toContain('more-pulls');
    const fork = rig({ ...conflicted, pulls: [CONFLICTED_PULL, { ...second, fork: true }] });
    await passOf(fork);
    expect(fork.tracker.labelsOf(7)).toStrictEqual(['stage:green']);
  });

  it('[PCJ-30] an item that a person puts back by hand after the return stays there (invalid)', async () => {
    const r = rig(conflicted);
    await passOf(r);
    expect(r.tracker.labelsOf(7)).toStrictEqual(['stage:green']);
    await r.tracker.swapLabel(7, 'stage:green', 'stage:code-review')({});
    const later = new Date(SAMPLE_TIME + 300_000).toISOString();
    r.board.issues = r.board.issues.map((issue) => ({ ...issue, updatedAt: later }));
    const before = writesOf(r.tracker).length;
    const plan = await passOf(r);
    expect(writesOf(r.tracker)).toHaveLength(before);
    expect(r.tracker.labelsOf(7)).toStrictEqual(['stage:code-review']);
    expect(rowFor(plan, 70)?.facts).toStrictEqual(['conflict', 'returned-before']);
    const many = rig({
      pulls: [6, 7, 8, 9].map((issue) => ({
        ...CONFLICTED_PULL,
        number: issue * 10,
        issue,
        body: `Closes #${String(issue)}`,
      })),
      issues: [
        { number: 6, labels: ['stage:green'] },
        { number: 7 },
        { number: 8 },
        { number: 9, labels: ['stage:plan'] },
      ],
    });
    await passOf(many);
    for (const issue of [7, 8]) {
      await many.tracker.swapLabel(issue, 'stage:green', 'stage:code-review')({});
    }
    many.board.issues = many.board.issues.map((issue) => ({ ...issue, updatedAt: later }));
    expect(summary(await passOf(many))).toBe(
      '4 PRs: 0 lost, 0 process, 0 returned, 4 conflicts, 0 stale, 2 returned before',
    );
    const lists = many.log.events.filter((e) => e.event === 'pr-care-list');
    expect(lists.at(-1)?.detail).toMatchObject({ conflicts: 4, returnedBefore: 2 });
  });

  it('[PCJ-31] a closed issue in the first line and an open one below it: the comment says only that the first is closed (valid)', async () => {
    const r = rig({
      pulls: [{ number: 11, body: 'Closes #2910\nCloses #8' }],
      issues: [{ number: 2910, state: 'closed' }, { number: 8 }],
    });
    await passOf(r);
    expect(linesOf(r.tracker, 11)).toStrictEqual([
      ['The issue of this PR is #2910, and #2910 is closed.', RULE],
    ]);
  });

  it('[PCJ-32] a PR with a failed read counts as not read in the summary and in the log, and a lost PR stays lost (exceptional)', async () => {
    const r = rig({ pulls: [{ number: 10, body: 'Text.' }] });
    r.git.failNext('mergeCheck', 'bad object');
    const lost = await passOf(r);
    expect(summary(lost)).toBe(
      '1 PRs: 1 lost, 0 process, 0 returned, 0 conflicts, 0 stale, 1 not read',
    );
    const [event] = r.log.events.filter((e) => e.event === 'pr-care-list');
    expect(event?.detail).toMatchObject({ pulls: 1, lost: 1, notRead: 1 });
    const held = rig(conflicted);
    held.tracker.failNext('comments', 'outage');
    expect(summary(await passOf(held))).toContain('1 not read');
  });

  it('[PCJ-33] only the verdict red gives no write, and a timed out job is named (invalid, valid)', async () => {
    const redBy = (failed: string, checkStatus: string): Seed => ({
      pulls: [{ number: 70, issue: 7, body: 'Closes #7', failed, checkStatus }],
      issues: [{ number: 7, labels: ['stage:plan-review'] }],
    });
    for (const name of ['CI', 'Verdict', 'review/verdict']) {
      const r = rig(redBy(name, 'failure'));
      const plan = await passOf(r);
      expect(writesOf(r.tracker)).toStrictEqual([]);
      expect(rowFor(plan, 70)).toBeUndefined();
    }
    const slow = rig(redBy('Gates', 'timed_out'));
    await passOf(slow);
    expect(linesOf(slow.tracker, 7)[0]?.[0]).toBe('CI RED Gates');
  });

  it('[PCJ-34] a cancelled check stands on the list and gets no write (invalid)', async () => {
    const r = rig({
      pulls: [
        { number: 70, issue: 7, body: 'Closes #7', failed: 'Gates', checkStatus: 'cancelled' },
      ],
      issues: [{ number: 7, labels: ['stage:plan-review'] }],
    });
    const plan = await passOf(r);
    expect(writesOf(r.tracker)).toStrictEqual([]);
    expect(rowFor(plan, 70)?.facts).toStrictEqual(['cancelled-check']);
  });
});
