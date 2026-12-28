import { checkStateOf, isoOf, knownCheckWord } from '@better-effect/zf-model';
import type { PullCheck, ResultEffect, WorkState } from '@better-effect/zf-model';
import { approvedVerdict } from '@better-effect/zf-process-rules';
import type { LedgerEntry } from '@better-effect/zf-state';
import { VERDICT_CHECK } from '@better-effect/zf-work-order';
import type { Gathered } from './effect-gather.ts';

const VERDICT_JOB = 'Verdict';
const REVIEW_CHECKS: readonly string[] = Object.freeze([VERDICT_JOB, VERDICT_CHECK]);
const AGGREGATE_CHECK = 'CI';
const LATEST = Number.POSITIVE_INFINITY;
const EARLIEST = Number.NEGATIVE_INFINITY;
const TIMESTAMP = Object.freeze(
  /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u,
);
const UNPROVEN_WHY =
  'no proof that Verdict started before the success of review/verdict, so a re-run could repeat: read its log';
const QUEUED_WHY = 'a QUEUED marker names this head: read the log of Verdict';

export const REVIEW_ONLY_WHY =
  'no job of the PR failed: `Verdict` fails until this review approves the head, and `CI` fails with it. GREEN cannot repair that. Send no failed-check marker and no move to green for it: go on with the review (`ai-sdlc/responsibilities/code-review/review-code.md`), and approve or request changes';

export function reviewOnlyFailure(
  key: string,
  state: WorkState,
  g: Pick<Gathered, 'snapshot'>,
): string | undefined {
  if (key !== 'failed-check' || state !== 'code-review') return undefined;
  const failed = (g.snapshot.pull?.checks ?? [])
    .filter((check) => checkStateOf(check) === 'failure')
    .map((check) => check.name);
  const review = failed.some((name) => REVIEW_CHECKS.includes(name));
  const other = failed.some((name) => name !== AGGREGATE_CHECK && !REVIEW_CHECKS.includes(name));
  return review && !other ? REVIEW_ONLY_WHY : undefined;
}

function isCalendarDay(day: string): boolean {
  const at = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(at) && isoOf(at).startsWith(day);
}

function timeOf(check: PullCheck, unread: number): number {
  const at = check.at ?? '';
  const day = TIMESTAMP.exec(at)?.[1];
  return day !== undefined && isCalendarDay(day) ? Date.parse(at) : unread;
}

function newestOf(
  checks: readonly PullCheck[],
  name: string,
  source: NonNullable<PullCheck['source']>,
): PullCheck | undefined {
  const named = checks.filter((check) => check.name === name && check.source === source);
  return named.toSorted((a, b) => timeOf(a, LATEST) - timeOf(b, LATEST)).at(-1);
}

function checksProblem(checks: readonly PullCheck[]): string | undefined {
  const status = newestOf(checks, VERDICT_CHECK, 'status');
  if (status === undefined || checkStateOf(status) !== 'success') {
    return 'the head has no success of review/verdict';
  }
  const job = newestOf(checks, VERDICT_JOB, 'job');
  if (job === undefined || checkStateOf(job) !== 'failure') return 'the job Verdict is not red';
  return timeOf(job, LATEST) < timeOf(status, EARLIEST) ? undefined : UNPROVEN_WHY;
}

export function rerunSeen(checks: readonly PullCheck[]): 'landed' | 'open' | 'unproven' {
  const job = newestOf(checks, VERDICT_JOB, 'job');
  if (job === undefined || !knownCheckWord(job.status.toLowerCase())) return 'unproven';
  if (checkStateOf(job) !== 'failure') return 'landed';
  const status = newestOf(checks, VERDICT_CHECK, 'status');
  if (status === undefined || checkStateOf(status) !== 'success') return 'unproven';
  const started = timeOf(job, Number.NaN);
  const approved = timeOf(status, Number.NaN);
  if (Number.isNaN(started) || Number.isNaN(approved)) return 'unproven';
  return started < approved ? 'open' : 'landed';
}

export function approvedHeadOf(markers: Gathered['markers']): string | undefined {
  return approvedVerdict(markers, 'code-review')?.fields.get('sha');
}

function followsSuccess(before: readonly ResultEffect[]): boolean {
  const last = before.at(-1);
  return last?.kind === 'verdict-status' && last.state === 'success';
}

function writtenHeadOf(
  before: readonly ResultEffect[],
  ledger: readonly LedgerEntry[],
): string | undefined {
  const index = before.length - 1;
  const intent = ledger.findLast((entry) => entry.index === index && entry.phase === 'intent');
  return intent?.receipt.head;
}

export function rerunHeadOf(
  markers: Gathered['markers'],
  before: readonly ResultEffect[],
  ledger: readonly LedgerEntry[],
): string | undefined {
  return followsSuccess(before) ? writtenHeadOf(before, ledger) : approvedHeadOf(markers);
}

export function pairProblem(
  gathered: Pick<Gathered, 'snapshot' | 'markers'>,
  before: readonly ResultEffect[],
  ledger: readonly LedgerEntry[],
): string | undefined {
  if (!followsSuccess(before)) return undefined;
  const written = writtenHeadOf(before, ledger);
  const heads = [gathered.snapshot.pull?.headSha, approvedHeadOf(gathered.markers)];
  if (written !== undefined && heads.every((head) => head === written)) return undefined;
  const [head = 'none', approved = 'none'] = heads;
  return `the success was written for ${written ?? 'no recorded head'}, the head is ${head} and the approval names ${approved}: nothing was re-run`;
}

function isQueued(markers: Gathered['markers'], head: string): boolean {
  return markers.some((marker) => marker.key === 'queued' && marker.fields.get('sha') === head);
}

export function resendProblem(
  markers: Gathered['markers'],
  before: readonly ResultEffect[],
  head: string,
): string | undefined {
  const approved = approvedHeadOf(markers) ?? 'no head';
  if (approved !== head) return `the newest approval names ${approved}, not the checked ${head}`;
  return !followsSuccess(before) && isQueued(markers, head) ? QUEUED_WHY : undefined;
}

export function verdictRerunProblem(
  gathered: Pick<Gathered, 'snapshot' | 'markers'>,
): string | undefined {
  const { pull } = gathered.snapshot;
  if (pull === undefined) return 'the item has no pull request';
  const approved = approvedHeadOf(gathered.markers);
  if (approved !== pull.headSha) {
    return 'rerun-verdict follows a success status, or needs an approved head';
  }
  return isQueued(gathered.markers, pull.headSha) ? QUEUED_WHY : checksProblem(pull.checks);
}
