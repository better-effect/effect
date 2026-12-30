import { err, ok, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { jobPortsKit } from '@better-effect/zf-job-contract/testkit';
import type { JobPortsKit } from '@better-effect/zf-job-contract/testkit';
import type { JobPass, JobPassPorts } from '@better-effect/zf-job-contract';
import { TrackerError, isoOf } from '@better-effect/zf-model';
import type { IssueSnapshot, PullSnapshot, TrackerComment } from '@better-effect/zf-model';
import type { MergeGroupRun } from '@better-effect/zf-ports';
import { SAMPLE_REPOSITORY, SAMPLE_TIME, fakeTracker } from '@better-effect/zf-testkit';
import type { FakeTracker, TrackerSeed } from '@better-effect/zf-testkit';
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

export function pullOf(number: number, over: Partial<PullSnapshot> = {}): PullSnapshot {
  return {
    number,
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

export function commentOf(id: number, body: string, trusted = true): TrackerComment {
  const at = isoOf(SAMPLE_TIME - HOUR);
  return { id, url: '', author: 'octo', createdAt: at, updatedAt: at, body, trusted };
}

export const THREE: readonly MergeGroupRun[] = Object.freeze([
  groupRun(1, 11),
  groupRun(2, 12),
  groupRun(3, 13),
]);

export interface RigOver {
  readonly runs?: readonly MergeGroupRun[];
  readonly logs?: Readonly<Record<number, string>>;
  readonly files?: Readonly<Record<number, readonly string[]>>;
  readonly rights?: readonly string[];
  readonly seed?: Partial<TrackerSeed>;
  readonly stored?: unknown;
  readonly noCi?: boolean;
}

export interface MainCareKit {
  readonly ports: JobPassPorts;
  readonly pass: JobPass;
  readonly tracker: FakeTracker;
  readonly kit: JobPortsKit;
  readonly logReads: number[];
  readonly ranges: string[];
  readonly broken: Set<number>;
}

const unread = (): TrackerError =>
  new TrackerError({ message: 'no log', class: 'outage', status: 502, write: false });

export function mainCareKit(over: RigOver = {}): MainCareKit {
  const { runs = THREE, logs = {}, files = {}, rights = ['file-p0'], seed = {} } = over;
  const kit = jobPortsKit({ job: 'main-care', rights, stored: over.stored });
  const tracker = fakeTracker(
    {
      repository: SAMPLE_REPOSITORY,
      login: 'octo',
      mergeGroupRuns: runs,
      pulls: runs.map((run) => pullOf(run.pull)),
      ...seed,
    },
    kit.clock,
  );
  const logReads: number[] = [];
  const ranges: string[] = [];
  const broken = new Set<number>();
  const ciRuns: NonNullable<JobPassPorts['tracker']['ciRuns']> = {
    runsOf: () => async () => Promise.resolve(ok([])),
    jobsOf: (runID) => async () =>
      Promise.resolve(
        ok([
          {
            id: runID,
            headSha: sha(runID),
            started: true,
            done: true,
            steps: [{ name: 'Unit tests (nx)', done: true, conclusion: 'failure' }],
          },
        ]),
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
    revParse: (ref) => async () => Promise.resolve(ok(ref)),
    diff: (_cwd, range) => async () => {
      ranges.push(range);
      const head = range.split('...')[1] ?? '';
      const changed = files[Number.parseInt(head, 16)] ?? ['src/other.ts'];
      return Promise.resolve(ok(changed.join('\n')));
    },
  };
  const ports: JobPassPorts = {
    ...kit.ports,
    git,
    tracker: over.noCi === true ? tracker : { ...tracker, ciRuns },
  };
  return { ports, pass: kit.pass, tracker, kit, logReads, ranges, broken };
}

export const filedIn = (tracker: FakeTracker): readonly unknown[] =>
  tracker.calls.filter(({ method }) => method === 'fileIssue');

export const postedIn = (tracker: FakeTracker): readonly unknown[] =>
  tracker.calls.filter(({ method }) => method === 'postComment');
