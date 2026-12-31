import type { ItemSnapshot } from '@better-effect/zf-model';
import { countOrNone, fieldsOf, firstLineOf, wordsOf } from '@better-effect/zf-model';

export type MarkerKey =
  | 'plan-ready'
  | 'tests-ready'
  | 'implementation-ready'
  | 'verified'
  | 'verdict-approved'
  | 'verdict-changes-requested'
  | 'dispute'
  | 'dispute-accepted'
  | 'dispute-rejected'
  | 'frozen-line-missing'
  | 'tests-carried'
  | 'plan-gap'
  | 'lint-plan-gap'
  | 'plan-files-added'
  | 'plan-amendment'
  | 'failed-check'
  | 'conflict'
  | 'not-ready'
  | 'queued'
  | 'queue-retry'
  | 'queue-ejected'
  | 'merge-check-failed'
  | 'merge-withdrawn'
  | 'pick'
  | 'decided-by-models'
  | 'models-disagree'
  | 'question'
  | 'needs-a-person'
  | 'ready-for-owner-merge'
  | 'settled'
  | 'criterion-reworded'
  | 'naming-handled'
  | 'naming-handled-none'
  | 'none';
export type ReviewStage = 'plan-review' | 'red-review' | 'code-review';
export type MarkerWord = 'PLAN READY' | 'RED READY' | 'GREEN READY' | 'DISPUTE';

export interface ItemMarker {
  readonly key: MarkerKey;
  readonly firstLine: string;
  readonly body: string;
  readonly author: string;
  readonly createdAt: string;
  readonly url: string;
  readonly on: 'issue' | 'pr';
  readonly fields: ReadonlyMap<string, string>;
}

export interface MarkerLine {
  readonly key: MarkerKey;
  readonly pattern: Readonly<RegExp>;
}
interface NeverLine {
  readonly key: string;
  readonly pattern: Readonly<RegExp>;
}

export const ANSWER_START: Readonly<RegExp> = Object.freeze(/^ANSWER(?:$|:| (?!to\b))/u);
export const MARKER_LINES: readonly MarkerLine[] = Object.freeze([
  Object.freeze({
    key: 'plan-ready',
    pattern: /^PLAN READY round=(\S+) planner=(\S+) model=(\S+)(?: .*)?$/u,
  }),
  Object.freeze({
    key: 'tests-ready',
    pattern: /^RED READY round=(\S+) worker=(\S+) model=(\S+) sha=(\S+)(?: no-verify=\S+)?$/u,
  }),
  Object.freeze({
    key: 'implementation-ready',
    pattern: /^GREEN READY round=(\S+) worker=(\S+) model=(\S+) sha=(\S+)$/u,
  }),
  Object.freeze({
    key: 'verified',
    pattern: /^VERIFIED sha=(\S+) files=(\S+) command="[^"]*" findings=0(?: delivered-by=#\S+)?$/u,
  }),
  Object.freeze({ key: 'verdict-approved', pattern: /^VERDICT: APPROVED$/u }),
  Object.freeze({ key: 'verdict-changes-requested', pattern: /^VERDICT: CHANGES_REQUESTED$/u }),
  Object.freeze({
    key: 'dispute-accepted',
    pattern: /^DISPUTE ACCEPTED round=(\S+) worker=(\S+) model=(\S+) sha=(\S+)$/u,
  }),
  Object.freeze({
    key: 'dispute-rejected',
    pattern: /^DISPUTE REJECTED round=(\S+) worker=(\S+) model=(\S+)$/u,
  }),
  Object.freeze({
    key: 'dispute',
    pattern: /^DISPUTE round=(\S+) worker=(\S+) model=(\S+) head=(.+)$/u,
  }),
  Object.freeze({
    key: 'frozen-line-missing',
    pattern: /^FROZEN LINE MISSING sha=(\S+) verdict=(\S+)$/u,
  }),
  Object.freeze({ key: 'tests-carried', pattern: /^RED CARRIED sha=(\S+) model=(\S+)$/u }),
  Object.freeze({ key: 'lint-plan-gap', pattern: /^PLAN GAP \(lint\): /u }),
  Object.freeze({ key: 'plan-gap', pattern: /^PLAN GAP: /u }),
  Object.freeze({ key: 'plan-files-added', pattern: /^PLAN FILES ADDED: /u }),
  Object.freeze({ key: 'plan-amendment', pattern: /^PLAN AMENDMENT/u }),
  Object.freeze({ key: 'failed-check', pattern: /^CI RED /u }),
  Object.freeze({ key: 'conflict', pattern: /^MERGE CONFLICT/u }),
  Object.freeze({ key: 'not-ready', pattern: /^NOT READY: /u }),
  Object.freeze({ key: 'queued', pattern: /^QUEUED sha=(\S+)$/u }),
  Object.freeze({ key: 'queue-retry', pattern: /^QUEUE RETRY /u }),
  Object.freeze({ key: 'queue-ejected', pattern: /^QUEUE EJECTED /u }),
  Object.freeze({ key: 'merge-check-failed', pattern: /^MERGE CHECK FAILED /u }),
  Object.freeze({ key: 'merge-withdrawn', pattern: /^MERGE WITHDRAWN: /u }),
  Object.freeze({
    key: 'pick',
    pattern:
      /^PICK option=(\S+) vendor=(\S+) model=(\S+) run=(\S+) order=(\S+) confidence=(low|medium|high): .+$/u,
  }),
  Object.freeze({ key: 'decided-by-models', pattern: /^DECIDED BY MODELS option=/u }),
  Object.freeze({ key: 'models-disagree', pattern: /^MODELS DISAGREE: /u }),
  Object.freeze({ key: 'question', pattern: /^(?:QUESTION|## Q\S+:)/u }),
  Object.freeze({ key: 'needs-a-person', pattern: /^NEEDS-HUMAN/u }),
  Object.freeze({ key: 'ready-for-owner-merge', pattern: /^READY FOR OWNER MERGE sha=(\S+)$/u }),
  Object.freeze({ key: 'settled', pattern: /^SETTLED by /u }),
  Object.freeze({ key: 'criterion-reworded', pattern: /^AC REWORD/u }),
  Object.freeze({ key: 'naming-handled-none', pattern: /^NAMING-HANDLED follow-up=none/u }),
  Object.freeze({ key: 'naming-handled', pattern: /^NAMING-HANDLED follow-up=/u }),
]);
const NEVER_LINES: readonly NeverLine[] = Object.freeze([
  Object.freeze({ key: 'claim', pattern: /^CLAIM /u }),
  Object.freeze({ key: 'released', pattern: /^RELEASED /u }),
  Object.freeze({ key: 'trace', pattern: /^TRACE /u }),
  Object.freeze({ key: 'answer', pattern: ANSWER_START }),
  Object.freeze({ key: 'approved-by-a-person', pattern: /^APPROVED BY A PERSON/u }),
  Object.freeze({ key: 'rejected-by-a-person', pattern: /^REJECTED BY A PERSON/u }),
  Object.freeze({ key: 'review-grant', pattern: /^REVIEW GRANT /u }),
  Object.freeze({ key: 'quorum', pattern: /^QUORUM /u }),
  Object.freeze({ key: 'adopted-pr', pattern: /^ADOPTED PR /u }),
  Object.freeze({ key: 'process-pr-closed', pattern: /^ONE PROCESS PR: closed/u }),
  Object.freeze({ key: 'process-pr-reopened', pattern: /^ONE PROCESS PR: reopened/u }),
  Object.freeze({ key: 'spec-changed', pattern: /^SYNC [^ ]+: /u }),
  Object.freeze({ key: 'sync-return', pattern: /^SYNC RETURN /u }),
  Object.freeze({ key: 'polish', pattern: /^POLISH /u }),
  Object.freeze({ key: 'sweep-note-end', pattern: /^PASS /u }),
  Object.freeze({ key: 'watch-note', pattern: /^WATCHDOG /u }),
  Object.freeze({ key: 'team-idle', pattern: /^TEAM IDLE /u }),
  Object.freeze({ key: 'morning-report', pattern: /^MORNING REPORT/u }),
  Object.freeze({ key: 'goal-done', pattern: /^DOGFOOD \+ LINT COMPLETE/u }),
]);
export const NEVER_POSTED: readonly string[] = Object.freeze([
  'claim',
  'released',
  'trace',
  'contribute-start',
  'contribute-end',
  'job-lease',
  'answer',
  'approved-by-a-person',
  'rejected-by-a-person',
  'review-grant',
  'quorum',
  'adopted-pr',
  'process-pr-closed',
  'process-pr-reopened',
  'spec-changed',
  'sync-return',
  'polish',
  'sweep-note-end',
  'watch-note',
  'team-idle',
  'morning-report',
  'goal-done',
  'finding-fix',
  'finding-decision',
  'finding-follow-up',
  'tests-frozen-a-line-in-the-pr-body',
  'naming-key-the-first-line-of-the-issue-body',
  'naming-follow-up-a-line-in-the-issue-body',
]);
export const ALWAYS_MARKERS: readonly MarkerKey[] = Object.freeze([
  'none',
  'question',
  'needs-a-person',
  'settled',
  'criterion-reworded',
  'naming-handled',
  'naming-handled-none',
]);
const AUTHOR_WORDS: Readonly<Record<MarkerWord, MarkerKey>> = Object.freeze({
  'PLAN READY': 'plan-ready',
  'RED READY': 'tests-ready',
  'GREEN READY': 'implementation-ready',
  DISPUTE: 'dispute',
});

export function markerKeyOfLine(firstLine: string): MarkerKey | 'never' | undefined {
  const text = firstLine.replace(/\r$/u, '');
  const found = MARKER_LINES.find((entry) => entry.pattern.test(text));
  if (found !== undefined) return found.key;
  return NEVER_LINES.some((entry) => entry.pattern.test(text)) ? 'never' : undefined;
}

export function uncoveredKeys(keys: Iterable<string>): readonly string[] {
  const known = new Set<string>([...MARKER_LINES.map((entry) => entry.key), ...NEVER_POSTED]);
  return [...keys].filter((key) => !known.has(key));
}

function allFields(body: string): ReadonlyMap<string, string> {
  const fields = new Map<string, string>();
  for (const line of body.split(/\r?\n/u).slice(0, 3)) {
    for (const [name, value] of fieldsOf(wordsOf(line))) {
      if (!fields.has(name)) fields.set(name, value);
    }
  }
  return fields;
}

export function itemMarkersOf(
  snapshot: Pick<ItemSnapshot, 'issueComments' | 'pullComments'>,
): readonly ItemMarker[] {
  const issue = snapshot.issueComments
    .filter((comment) => comment.trusted)
    .map((comment) => ({ comment, on: 'issue' as const }));
  const pull = snapshot.pullComments
    .filter((comment) => comment.trusted)
    .map((comment) => ({ comment, on: 'pr' as const }));
  return [...issue, ...pull]
    .flatMap(({ comment, on }): readonly ItemMarker[] => {
      const firstLine = firstLineOf(comment.body);
      const key = markerKeyOfLine(firstLine);
      return key === undefined || key === 'never'
        ? []
        : [
            {
              key,
              firstLine,
              body: comment.body,
              author: comment.author,
              createdAt: comment.createdAt,
              url: comment.url,
              on,
              fields: allFields(comment.body),
            },
          ];
    })
    .toSorted((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

export function markerRoundOf(marker: ItemMarker): number | undefined {
  return countOrNone(marker.fields.get('round'));
}

function nextRound(rounds: readonly number[]): number {
  const earlier = rounds.length + 1;
  return rounds.includes(earlier) ? Math.max(...rounds) + 1 : earlier;
}

export function expectedMarkerRound(markers: readonly ItemMarker[], word: MarkerWord): number {
  const key = AUTHOR_WORDS[word];
  return nextRound(
    markers.filter((marker) => marker.key === key).map((marker) => markerRoundOf(marker) ?? 0),
  );
}

function isVerdict(marker: ItemMarker): boolean {
  return marker.key === 'verdict-approved' || marker.key === 'verdict-changes-requested';
}

export function expectedVerdictRound(markers: readonly ItemMarker[], stage: ReviewStage): number {
  return nextRound(
    markers
      .filter((marker) => isVerdict(marker) && marker.fields.get('stage') === stage)
      .map((marker) => markerRoundOf(marker) ?? 0),
  );
}

export function newestOfKey(
  markers: readonly ItemMarker[],
  key: MarkerKey,
): ItemMarker | undefined {
  return markers.findLast((marker) => marker.key === key);
}

export function approvedVerdict(
  markers: readonly ItemMarker[],
  stage: ReviewStage,
): ItemMarker | undefined {
  return markers.findLast(
    (marker) => marker.key === 'verdict-approved' && marker.fields.get('stage') === stage,
  );
}
