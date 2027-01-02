import { err, ok, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { boardIssue, boardPull, jobPortsKit } from '@better-effect/zf-job-contract/testkit';
import type { JobPortsKit } from '@better-effect/zf-job-contract/testkit';
import type { JobPass, JobPassPorts } from '@better-effect/zf-job-contract';
import { GitError, TrackerError, isoOf } from '@better-effect/zf-model';
import type {
  BoardIssue,
  BoardPull,
  IssueSnapshot,
  JSONValue,
  PullSnapshot,
  QueueEvent,
  QueueState,
  TrackerComment,
} from '@better-effect/zf-model';
import type { CiJob, MergeGroupRun } from '@better-effect/zf-ports';
import { SAMPLE_REPOSITORY, SAMPLE_TIME, fakeTracker } from '@better-effect/zf-testkit';
import type { FakeTracker, TrackerSeed } from '@better-effect/zf-testkit';
import { storedNotes } from '../../src/run-notes.ts';
import type { RunNote } from '../../src/run-notes.ts';
import { HVQ_206_LOG } from '../fixtures/queue-logs.ts';

export const HOUR = 3_600_000;

export async function value<A, E>(source: Op<A, E>): Promise<A> {
  const done = await source({});
  if (done.kind !== 'ok') return panic(done);
  return done.value;
}

export const sha = (n: number): string => n.toString(16).padStart(40, '0');

export function groupRun(
  id: number,
  pull: number,
  over: Partial<MergeGroupRun> = {},
): MergeGroupRun {
  return {
    id,
    pull,
    baseSha: sha(9000),
    headSha: sha(id),
    state: 'failed',
    startedAt: isoOf(SAMPLE_TIME - HOUR),
    ...over,
  };
}

export function pullOf(
  number: number,
  over: Partial<PullSnapshot> = {},
): PullSnapshot & { readonly baseBranch: string } {
  return {
    number,
    baseBranch: 'main',
    title: `Pull ${String(number)}`,
    url: `https://github.com/${SAMPLE_REPOSITORY}/pull/${String(number)}`,
    body: '',
    draft: false,
    state: 'open',
    mergeable: 'MERGEABLE',
    mergeState: 'clean',
    branch: `pr-${String(number)}`,
    headRepository: SAMPLE_REPOSITORY,
    trusted: true,
    headSha: sha(number),
    checks: [{ name: 'unit', status: 'success', link: '', runId: null }],
    reviews: [],
    reviewComments: [],
    ...over,
  };
}

export function issueOf(number: number, over: Partial<IssueSnapshot> = {}): IssueSnapshot {
  return {
    number,
    restId: 100_000 + number,
    title: `Issue ${String(number)}`,
    url: `https://github.com/${SAMPLE_REPOSITORY}/issues/${String(number)}`,
    state: 'open',
    labels: ['priority:P0'],
    body: '',
    createdAt: isoOf(SAMPLE_TIME - 2 * HOUR),
    assignees: [],
    ...over,
  };
}

export function commentOf(
  id: number,
  body: string,
  trusted = true,
  at = isoOf(SAMPLE_TIME - HOUR),
): TrackerComment {
  return { id, url: '', author: 'octo', createdAt: at, updatedAt: at, body, trusted };
}

export const THREE: readonly MergeGroupRun[] = Object.freeze([
  groupRun(1, 11),
  groupRun(2, 12),
  groupRun(3, 13),
]);

export interface RigOver {
  readonly jobs?: (run: number) => readonly CiJob[];
  readonly runs?: readonly MergeGroupRun[];
  readonly logs?: Readonly<Record<number, string>>;
  readonly files?: Readonly<Record<number, readonly string[]>>;
  readonly rights?: readonly string[];
  readonly seed?: Partial<TrackerSeed>;
  readonly stored?: unknown;
  readonly noCi?: boolean;
  readonly options?: JSONValue | undefined;
  readonly autoOnly?: boolean;
  readonly missingHeads?: readonly string[];
  readonly failedFetches?: number;
  readonly patches?: Readonly<Record<number, string>>;
}

export interface MainCareKit {
  readonly ports: JobPassPorts;
  readonly pass: JobPass;
  readonly tracker: FakeTracker;
  readonly kit: JobPortsKit;
  readonly logReads: number[];
  readonly namesOnly: boolean[];
  readonly ranges: string[];
  readonly clones: string[];
  readonly broken: Set<number>;
  readonly queues: Record<number, QueueState>;
  readonly fetches: string[];
}

export function patchOf(files: readonly string[]): string {
  return files.map((file) => `diff --git a/${file} b/${file}\n@@ -1 +1 @@\n-a\n+b`).join('\n');
}

function withAdded(queue: QueueState, at: string, entry: string | null): QueueState {
  const added = { kind: 'added', at, reason: null, beforeSha: null } as const;
  return { ...queue, entry, events: [...queue.events, added] };
}

function queueWrites(
  tracker: FakeTracker,
  queues: Record<number, QueueState>,
  over: { readonly autoOnly: boolean; readonly now: () => string },
): Pick<JobPassPorts['tracker'], 'queuePull' | 'enqueuePull'> {
  const entered = (pr: number, entry: string | null): void => {
    const queue = queues[pr] ?? { state: 'OPEN', headSha: sha(pr), entry: null, events: [] };
    queues[pr] = withAdded(queue, over.now(), entry);
  };
  return {
    queuePull: (pr, head) => async (env) => {
      const done = await tracker.queuePull(pr, head)(env);
      if (done.kind === 'ok' && !over.autoOnly) entered(pr, 'QUEUED');
      return done;
    },
    enqueuePull: (pr, head) => async (env) => {
      const done = await tracker.enqueuePull(pr, head)(env);
      if (done.kind === 'ok') entered(pr, 'QUEUED');
      return done;
    },
  };
}

const unread = (): TrackerError =>
  new TrackerError({ message: 'no log', class: 'outage', status: 502, write: false });

export function mainCareKit(over: RigOver = {}): MainCareKit {
  const { runs = THREE, logs = {}, files = {}, rights = ['file-p0'], seed = {} } = over;
  const options = over.options === undefined ? {} : { options: over.options };
  const kit = jobPortsKit({ job: 'main-care', rights, stored: over.stored, ...options });
  const queues: Record<number, QueueState> = { ...seed.queues };
  const tracker = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      mergeGroupRuns: runs,
      pulls: runs.map((run) => pullOf(run.pull)),
      ...seed,
      queues,
    },
    kit.clock,
  );
  const logReads: number[] = [];
  const namesOnly: boolean[] = [];
  const ranges: string[] = [];
  const clones: string[] = [];
  const broken = new Set<number>();
  const fetches: string[] = [];
  const ciRuns: NonNullable<JobPassPorts['tracker']['ciRuns']> = {
    runsOf: () => async () => Promise.resolve(ok([])),
    jobsOf: (runID) => async () =>
      Promise.resolve(
        ok(
          over.jobs?.(runID) ?? [
            {
              id: runID,
              headSha: sha(runID),
              started: true,
              done: true,
              steps: [{ name: 'Unit tests (nx)', done: true, conclusion: 'failure' }],
            },
          ],
        ),
      ),
    jobLog: (jobID) => async () => {
      await Promise.resolve();
      if (broken.has(jobID)) return err(unread());
      logReads.push(jobID);
      return ok(logs[jobID] ?? HVQ_206_LOG);
    },
  };
  const git: JobPassPorts['git'] = {
    ...kit.ports.git,
    fetch: () => async () => {
      fetches.push('origin');
      const fails = fetches.length <= (over.failedFetches ?? 0);
      return Promise.resolve(
        fails ? err(new GitError({ message: 'no network', args: [], stderr: '' })) : ok(undefined),
      );
    },
    countCommits: () => async () => Promise.resolve(ok(0)),
    showFile: () => async () => Promise.resolve(ok('{"rules":{"one":"error"}}')),
    revParse: (ref) => async () => {
      const resolved = ref === 'origin/main' ? sha(9999) : ref;
      return Promise.resolve(ok(over.missingHeads?.includes(ref) === true ? undefined : resolved));
    },
    diff: (cwd, range, onlyNames) => async () => {
      namesOnly.push(onlyNames);
      ranges.push(range);
      clones.push(cwd);
      const head = Number.parseInt(range.split('...')[1] ?? '', 16);
      const changed = files[head] ?? ['src/other.ts'];
      if (onlyNames) return Promise.resolve(ok(changed.join('\n')));
      return Promise.resolve(ok(over.patches?.[head] ?? patchOf(changed)));
    },
  };
  const written = queueWrites(tracker, queues, {
    autoOnly: over.autoOnly === true,
    now: () => isoOf(kit.clock.now()),
  });
  const served = { ...tracker, ...written };
  const ports: JobPassPorts = {
    ...kit.ports,
    git,
    tracker: over.noCi === true ? served : { ...served, ciRuns },
  };
  return {
    ports,
    pass: kit.pass,
    tracker,
    kit,
    logReads,
    namesOnly,
    ranges,
    clones,
    broken,
    queues,
    fetches,
  };
}

export const filedIn = (tracker: FakeTracker): readonly unknown[] =>
  tracker.calls.filter(({ method }) => method === 'fileIssue');

export const postedIn = (tracker: FakeTracker): readonly unknown[] =>
  tracker.calls.filter(({ method }) => method === 'postComment');

export const CAUSE = 5;
export const ADDED_AT = isoOf(SAMPLE_TIME - 4 * HOUR);
export const REMOVED_AT = isoOf(SAMPLE_TIME - 3 * HOUR);
export const MERGED_AT = isoOf(SAMPLE_TIME - 2 * HOUR);

export function queueEvent(
  kind: 'added' | 'removed',
  at: string,
  reason: string | null = null,
): QueueEvent {
  return { kind, at, reason, beforeSha: null };
}

export function ejected(
  pr: number,
  removedAt = REMOVED_AT,
  addedAt = ADDED_AT,
  reason: string | null = 'failed_checks',
): QueueState {
  const events = [queueEvent('added', addedAt), queueEvent('removed', removedAt, reason)];
  return { state: 'OPEN', headSha: sha(pr), entry: null, events };
}

export const linkText = (cause: number, at: string, ...others: readonly number[]): string => {
  const named = [cause, ...others].map((each) => `#${String(each)}`).join(', ');
  const word = others.length === 0 ? 'a cause' : 'causes';
  return `This pull request left the merge queue at ${at} for ${word} on main: ${named}.`;
};

export const verdictText = (head: string, word = 'APPROVED', stage = 'code-review'): string =>
  `VERDICT: ${word}\nstage=${stage} sha=${head} by=cloud/rev-9`;

export const approvedPull = (number: number, over: Partial<PullSnapshot> = {}): PullSnapshot =>
  pullOf(number, {
    branch: `issue-${String(number)}`,
    checks: [{ name: 'review/verdict', status: 'success', link: '', runId: null }],
    ...over,
  });

export interface Waiting {
  readonly pr: number;
  readonly issue: number;
  readonly priority?: string;
}

export interface World {
  readonly seed: {
    readonly issues: readonly IssueSnapshot[];
    readonly pulls: readonly PullSnapshot[];
  } & Partial<TrackerSeed>;
  readonly board: { readonly issues: readonly BoardIssue[]; readonly pulls: readonly BoardPull[] };
}

export function waitingSeed(items: readonly Waiting[]): World {
  const pulls = items.map(({ pr, issue }) =>
    approvedPull(pr, {
      branch: `issue-${String(issue)}`,
      body: `Closes #${String(issue)}`,
    }),
  );
  const repair = pullOf(50, {
    branch: `issue-${String(CAUSE)}`,
    state: 'merged',
    mergedAt: MERGED_AT,
  });
  const comments: Record<number, readonly TrackerComment[]> = {};
  const queues: Record<number, QueueState> = {};
  for (const [at, { pr, issue }] of items.entries()) {
    comments[pr] = [commentOf(200 + at, linkText(CAUSE, REMOVED_AT))];
    comments[issue] = [commentOf(300 + at, verdictText(sha(pr)))];
    queues[pr] = ejected(pr);
  }
  const labelsOf = ({ priority = 'priority:P2' }: Waiting) => ['stage:merge', priority];
  return {
    seed: {
      issues: [
        issueOf(CAUSE, { state: 'closed' }),
        ...items.map((item) => issueOf(item.issue, { labels: labelsOf(item) })),
      ],
      closedAt: { [CAUSE]: MERGED_AT },
      pulls: [repair, ...pulls],
      comments,
      queues,
    },
    board: {
      issues: items.map((item) => boardIssue(item.issue, labelsOf(item))),
      pulls: items.map(({ pr, issue }) => ({
        ...boardPull(pr, issue),
        headSha: sha(pr),
      })),
    },
  };
}

const waitingRun = ({ number }: BoardPull): MergeGroupRun =>
  groupRun(1000 + number, number, { startedAt: isoOf(Date.parse(REMOVED_AT) - 1000) });

const waitingNote = ({ number }: BoardPull): RunNote => {
  const id = `RUN-${String(number)}`;
  const key = `test zf-demo:test ${id}`;
  const spec = 'test/demo.spec.ts';
  return {
    id: 1000 + number,
    outside: true,
    keys: [{ key, kind: 'test', task: 'zf-demo:test', id, spec }],
  };
};

export function waitingKit(world: World, over: RigOver = {}): MainCareKit {
  const { pulls } = world.board;
  const rig = mainCareKit({
    runs: pulls.map(waitingRun),
    stored: storedNotes(new Map(pulls.map(waitingNote).map((note) => [note.id, note])), new Set()),
    rights: ['queue-again'],
    options: { personMerges: ['^ai-sdlc/'], lintRules: { list: 'rules.json', sources: {} } },
    ...over,
    seed: { ...world.seed, ...over.seed },
  });
  rig.kit.board.issues = world.board.issues;
  rig.kit.board.pulls = world.board.pulls;
  return rig;
}

export const callsOf = (tracker: FakeTracker, method: string): readonly unknown[] =>
  tracker.calls.filter((call) => call.method === method).map(({ args }) => args);
