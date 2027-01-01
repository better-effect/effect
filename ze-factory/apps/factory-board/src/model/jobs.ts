import type { JobName } from '@better-effect/zf-model';
import { parseJobLease } from '@better-effect/zf-process-rules';
import { given, newestFirst, timeOf } from './order.ts';
import type { BoardComment, JobRow } from './types.ts';

type JobLease = NonNullable<ReturnType<typeof parseJobLease>>;

const LISTED_JOBS: readonly JobName[] = Object.freeze([
  'sweep',
  'watch',
  'polish',
  'heal',
  'triage',
  'main-care',
  'pr-care',
  'close-finished',
  'questions',
  'review-learning',
]);

export interface LeaseEntry {
  readonly lease: JobLease;
  readonly comment: BoardComment;
}

export function jobLeases(sweepComments: readonly BoardComment[]): readonly LeaseEntry[] {
  return sweepComments.flatMap((comment) => {
    const lease = parseJobLease(comment.body);
    return lease === undefined ? [] : [{ lease, comment }];
  });
}

export function liveLeases(leases: readonly LeaseEntry[], now: number): readonly LeaseEntry[] {
  return leases.filter((entry) => timeOf(entry.lease.leaseUntil) > now);
}

function rowOf(job: JobName, leases: readonly LeaseEntry[], now: number): JobRow {
  const own = newestFirst(
    leases.filter((entry) => entry.lease.job === job),
    (entry) => entry.comment,
  );
  const holder = liveLeases(own, now).at(0);
  if (holder !== undefined) {
    const { run, ...rest } = holder.lease;
    return { ...rest, ...given('run', run), url: holder.comment.url, job };
  }
  const last = own.at(0);
  return last === undefined
    ? { job }
    : { job, lastLease: last.lease.leaseUntil, url: last.comment.url };
}

export function jobRows(sweepComments: readonly BoardComment[], now: number): readonly JobRow[] {
  const leases = jobLeases(sweepComments);
  const others = liveLeases(leases, now)
    .map(({ lease }) => lease.job)
    .filter((job) => !LISTED_JOBS.includes(job));
  const names = [...LISTED_JOBS, ...new Set(others.toSorted((a, b) => a.localeCompare(b)))];
  return names.map((job) => rowOf(job, leases, now));
}
