import type { PullLink } from '@better-effect/tools-pick';
import { isProcessPath } from '@better-effect/tools-process-docs';
import type { ProcessLayout } from '@better-effect/tools-process-docs';
import { LEASE_MS, checkStateOf, firstLineOf } from '@better-effect/zf-model';
import type { BoardIssue, BoardPull, PullCheck, TrackerComment } from '@better-effect/zf-model';
import type { MergeCheck } from '@better-effect/zf-ports';
import {
  holderOf,
  itemMarkersOf,
  markerKeyOfLine,
  parseMarker,
} from '@better-effect/zf-process-rules';
import type { ItemMarker, MarkerKey } from '@better-effect/zf-process-rules';

export interface PullFactsInput {
  readonly pull: BoardPull;
  readonly issue: BoardIssue | undefined;
  readonly morePulls?: boolean;
  readonly link: PullLink;
  readonly files: readonly string[] | undefined;
  readonly layout: ProcessLayout;
  readonly merge: MergeCheck | undefined;
  readonly mainSha: string | undefined;
  readonly checks: readonly PullCheck[] | undefined;
  readonly comments: readonly TrackerComment[] | undefined;
  readonly claimRefs: ReadonlySet<string>;
  readonly baseRef: string;
  readonly now: number;
}

export type PullFact =
  | 'no-issue'
  | 'not-open'
  | 'other-form'
  | 'process'
  | 'sync'
  | 'conflict'
  | 'failed-check'
  | 'waits-for-owner'
  | 'stale'
  | 'more-pulls'
  | 'returned-before'
  | 'cancelled-check'
  | 'for-a-person'
  | 'not-read';

export type NewestKey = MarkerKey | 'other';

export interface PullFacts {
  readonly input: PullFactsInput;
  readonly number: number;
  readonly headSha: string;
  readonly issue: number | undefined;
  readonly link: PullLink;
  readonly stage: string | undefined;
  readonly since: string | undefined;
  readonly facts: readonly PullFact[];
  readonly process: boolean;
  readonly held: boolean;
  readonly conflictFiles: readonly string[];
  readonly conflict: boolean;
  readonly failedCheck: string | undefined;
  readonly markers: readonly ItemMarker[];
  readonly newest: NewestKey | undefined;
  readonly waits: boolean;
}

const STAGE_PREFIX = 'stage:';
const SYNC_BRANCH = 'sync/';
const REVIEW_CHECKS = Object.freeze(['review/verdict', 'Verdict', 'CI']);
const NOT_RED = Object.freeze(['cancelled', 'stale', 'action_required']);
const RUN_LINE = Object.freeze(/^(?:CLAIM|RELEASED|TRACE) /u);
const ASKS_A_PERSON: readonly NewestKey[] = Object.freeze([
  'question',
  'needs-a-person',
  'models-disagree',
  'ready-for-owner-merge',
]);
const SHA = Object.freeze(/\b[0-9a-f]{7,40}\b/u);
const AGENT_PATH = Object.freeze(/^(?:[^/]+\.md$|\.(?:claude|gemini)\/)/iu);
const WAIT_LABEL = 'wait:owner';

export function isProcessPull(files: readonly string[], layout: ProcessLayout): boolean {
  return files.some((file) => isProcessPath(file, layout) || AGENT_PATH.test(file));
}

export function isSyncPull(pull: BoardPull): boolean {
  return pull.branch.startsWith(SYNC_BRANCH);
}

export function stageOf(labels: readonly string[]): string | undefined {
  const [first, ...others] = labels.filter((label) => label.startsWith(STAGE_PREFIX));
  return others.length === 0 ? first?.slice(STAGE_PREFIX.length) : undefined;
}

function isClaimed(input: PullFactsInput): boolean {
  const { issue, comments = [], claimRefs, now } = input;
  if (issue === undefined) return false;
  const markers = comments.flatMap((comment) => parseMarker(comment) ?? []);
  if (holderOf(markers, now, LEASE_MS) !== undefined) return true;
  const ref = new RegExp(`(?:^|/)claim/.+-${String(issue.number)}$`, 'u');
  return [...claimRefs].some((name) => ref.test(name));
}

function isConflict({ pull, merge }: PullFactsInput): boolean {
  return pull.signals?.conflict !== false && merge?.kind === 'conflict';
}

function isRed(check: PullCheck): boolean {
  return (
    checkStateOf(check) === 'failure' &&
    !NOT_RED.includes(check.status.toLowerCase()) &&
    !REVIEW_CHECKS.includes(check.name)
  );
}

function timeOf({ at }: PullCheck): number {
  const time = Date.parse(at ?? '');
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
}

function isLater(check: PullCheck, known: PullCheck): boolean {
  const runs = (check.runId ?? 0) - (known.runId ?? 0);
  return runs === 0 ? timeOf(check) > timeOf(known) : runs > 0;
}

function lastRunsOf(checks: readonly PullCheck[]): readonly PullCheck[] {
  const newest = new Map<string, PullCheck>();
  for (const check of checks) {
    const known = newest.get(check.name);
    if (known === undefined || isLater(check, known)) {
      newest.set(check.name, check);
    }
  }
  return [...newest.values()];
}

export function failedCheckOf(checks: readonly PullCheck[]): string | undefined {
  return lastRunsOf(checks).find(isRed)?.name;
}

function isCancelled(check: PullCheck): boolean {
  return check.status.toLowerCase() === 'cancelled' && !REVIEW_CHECKS.includes(check.name);
}

function newestOf(comments: readonly TrackerComment[]): NewestKey | undefined {
  return comments
    .filter((comment) => comment.trusted)
    .toSorted((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .flatMap(({ body }): readonly NewestKey[] => {
      const line = firstLineOf(body);
      if (RUN_LINE.test(line)) return [];
      const key = markerKeyOfLine(line);
      if (key === undefined) return [];
      return [key === 'never' ? 'other' : key];
    })
    .at(-1);
}

export function markerForHead(
  { markers, headSha }: Pick<PullFacts, 'markers' | 'headSha'>,
  key: MarkerKey,
): ItemMarker | undefined {
  return markers.findLast(
    (marker) =>
      marker.key === key &&
      marker.body.split(/[^0-9a-z]+/u).some((word) => SHA.test(word) && headSha.startsWith(word)),
  );
}

function factsOf(
  input: PullFactsInput,
  found: Pick<PullFacts, 'conflict' | 'failedCheck' | 'waits' | 'markers' | 'headSha'>,
): readonly PullFact[] {
  const { pull, link, files, layout, merge, comments, morePulls = false } = input;
  const returned =
    (found.conflict && markerForHead(found, 'conflict') !== undefined) ||
    (found.failedCheck !== undefined && markerForHead(found, 'failed-check') !== undefined);
  const unread = [files, merge, comments, input.checks].includes(undefined);
  const flags: readonly (readonly [PullFact, boolean])[] = [
    ['process', files !== undefined && isProcessPull(files, layout)],
    ['sync', isSyncPull(pull)],
    ['conflict', found.conflict],
    ['failed-check', found.failedCheck !== undefined],
    ['waits-for-owner', found.waits],
    ['more-pulls', morePulls],
    ['returned-before', returned],
    ['cancelled-check', lastRunsOf(input.checks ?? []).some(isCancelled)],
    ['not-read', unread],
  ];
  return [
    ...(link.kind === 'linked' ? [] : [link.kind]),
    ...flags.flatMap(([fact, holds]) => (holds ? [fact] : [])),
  ];
}

function waitsFor(issue: BoardIssue | undefined, newest: NewestKey | undefined): boolean {
  return (
    issue?.labels.includes(WAIT_LABEL) === true ||
    (newest !== undefined && ASKS_A_PERSON.includes(newest))
  );
}

export function pullFactsOf(input: PullFactsInput): PullFacts {
  const { pull, issue, link, files, layout, merge, comments, checks = [] } = input;
  const conflict = isConflict(input);
  const failedCheck = failedCheckOf(checks);
  const newest = newestOf(comments ?? []);
  const waits = waitsFor(issue, newest);
  const markers = itemMarkersOf({ issueComments: comments ?? [], pullComments: [] });
  const { headSha } = pull;
  return {
    input,
    number: pull.number,
    headSha,
    issue: link.kind === 'linked' || link.kind === 'not-open' ? link.issue : undefined,
    link,
    stage: issue === undefined ? undefined : stageOf(issue.labels),
    since: pull.updatedAt,
    facts: factsOf(input, { conflict, failedCheck, waits, markers, headSha }),
    process: files === undefined || isProcessPull(files, layout),
    held: isClaimed(input),
    conflict,
    conflictFiles: merge?.kind === 'conflict' ? merge.files : [],
    failedCheck,
    markers,
    newest,
    waits,
  };
}
