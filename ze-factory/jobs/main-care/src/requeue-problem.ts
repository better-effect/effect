import type {
  Blocker,
  IssueSnapshot,
  PullCheck,
  PullSnapshot,
  QueueState,
  TrackerComment,
} from '@better-effect/zf-model';
import type { Fact } from './fact.ts';

export interface RequeueValues {
  readonly repairedAt: number;
  readonly openCauses: readonly number[];
  readonly pull: Omit<PullSnapshot, 'checks' | 'mergeState'>;
  readonly checks: readonly PullCheck[];
  readonly mergeState: string;
  readonly paths: readonly string[];
  readonly threads: number;
  readonly decision: string;
  readonly queue: QueueState;
  readonly blockers: readonly Blocker[];
  readonly issue: Pick<IssueSnapshot, 'number' | 'labels' | 'state'>;
  readonly claimRefs: readonly string[];
  readonly pullComments: readonly TrackerComment[];
  readonly issueComments: readonly TrackerComment[];
}

export type RequeueFacts = {
  readonly [Name in keyof RequeueValues]: Fact<RequeueValues[Name]>;
};

export interface RequeueSetting {
  readonly causes: readonly number[];
  readonly now: number;
  readonly repository: string;
  readonly personMerges: readonly string[];
}

import { SKIPPED_KINDS, claimRef, isModelDecision } from '@better-effect/tools-pick';
import { LEASE_MS, MINUTE_MS, sameSha, checkStateOf } from '@better-effect/zf-model';
import {
  asksAPerson,
  newestKeyOf,
  holderOf,
  parseMarker,
  itemMarkersOf,
} from '@better-effect/zf-process-rules';
import { linkOf } from './link.ts';
import { known, UNKNOWN } from './fact.ts';
import type { Known } from './fact.ts';

export const NOT_KNOWN = 'a fact is not known';
export const NO_APPROVAL = 'the head has no approving code review';
export const PERSON = 'a path that only a person merges';
export const OPEN_CAUSE = 'a cause of the ejection is open';
const UNSAFE = '';

function pairOf(line: string): readonly string[] {
  if (!line.startsWith('diff --git a/') || line.includes('"')) return [UNSAFE];
  const pair = line.slice('diff --git a/'.length);
  const mid = (pair.length - 3) / 2;
  if (
    Number.isInteger(mid) &&
    pair.slice(mid, mid + 3) === ' b/' &&
    pair.slice(0, mid) === pair.slice(mid + 3)
  )
    return [pair.slice(0, mid)];

  const names = pair.split(' b/');
  if (names.length !== 2) return [UNSAFE];
  return names;
}
export function pathsOf(diff: string): RequeueFacts['paths'] {
  const paths: string[] = [];
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      paths.push(...pairOf(line));
    } else if (/^(?:rename|copy) (?:from|to) /u.test(line)) {
      const path = line.replace(/^(?:rename|copy) (?:from|to) /u, '');
      if (path.startsWith('"')) return known([UNSAFE]);
      paths.push(path);
    }
  }
  return paths.length === 0 ? UNKNOWN : known(paths);
}
export function pullFactsOf(
  pull: Fact<PullSnapshot>,
): Pick<RequeueFacts, 'pull' | 'checks' | 'mergeState'> {
  if (pull.kind === 'unknown') return { pull, checks: UNKNOWN, mergeState: UNKNOWN };
  const { mergeState, checks } = pull.value;
  return {
    pull,
    checks: checks.some((c) => checkStateOf(c) === 'pending') ? UNKNOWN : known(checks),
    mergeState: ['', 'unknown'].includes(mergeState.toLowerCase()) ? UNKNOWN : known(mergeState),
  };
}
type Ready = { readonly [K in keyof RequeueValues]: Known<RequeueValues[K]> };
function areKnown(facts: RequeueFacts): facts is Ready {
  return Object.values(facts).every((f) => f.kind === 'known');
}
function issueProblem(f: Ready, now: number): string | undefined {
  const { number, state, labels } = f.issue.value;
  if (state !== 'open') return 'the issue is closed';
  if (labels.filter((l) => l.startsWith('stage:')).join() !== 'stage:merge')
    return 'the issue is not in the merge stage';
  if (
    labels.some((l) =>
      ['wait:owner', 'wait:batch', 'system-change', 'kind:person-built'].includes(l),
    )
  )
    return 'a person builds the issue, or it waits on a person or changes the system';
  if (labels.some((l) => SKIPPED_KINDS.includes(l) || l === 'epic' || l === 'kind:decision'))
    return 'the issue is a decision, an epic, a tracking issue or process polish';
  if ([f.issueComments.value, f.pullComments.value].some((c) => asksAPerson(newestKeyOf(c))))
    return 'the newest marker asks a person';
  if (f.blockers.value.some((b) => b.open && !isModelDecision(b)))
    return 'an open issue blocks the issue';
  return claimProblem(f, now, number);
}
function claimProblem(f: Ready, now: number, number: number): string | undefined {
  const markers = f.issueComments.value.flatMap((c) => parseMarker(c) ?? []);
  if (holderOf(markers, now, LEASE_MS)) return 'a run holds the issue';
  if (
    markers.some(
      (marker) =>
        marker.kind === 'released' &&
        marker.reason === 'handoff' &&
        marker.stage === 'merge' &&
        now - Date.parse(marker.createdAt) < MINUTE_MS,
    )
  )
    return 'a run hands the issue off';
  if (f.claimRefs.value.some((r) => r.replace(/^refs\/heads\//u, '') === claimRef('merge', number)))
    return 'a worker holds a merge claim';
  return undefined;
}
function queueProblem(f: Ready, causes: readonly number[]): string | undefined {
  const link = linkOf(f.pullComments.value);
  const { events, state } = f.queue.value;
  const last = events
    .filter((e) => e.kind === 'removed')
    .toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  if (
    !link ||
    !last ||
    state !== 'OPEN' ||
    !['failed_checks', 'checks_timed_out'].includes(last.reason ?? '') ||
    last.at !== link.at ||
    link.causes.join() !== causes.join()
  )
    return 'the newest ejection has no link to these causes';
  return afterRemoval(f, link.at);
}
function afterRemoval(f: Ready, at: string): string | undefined {
  const { entry, events } = f.queue.value;
  if (Date.parse(at) >= f.repairedAt.value) return 'the ejection is not older than the repair';
  if (entry !== null || events.some((e) => e.kind === 'added' && Date.parse(e.at) > Date.parse(at)))
    return 'the pull request is in the queue again';
  return f.openCauses.value.length > 0 ? OPEN_CAUSE : undefined;
}
const ENDS = Object.freeze([
  'merge-withdrawn',
  'merge-check-failed',
  'conflict',
  'queue-ejected',
  'frozen-line-missing',
]);
function approved(f: Ready): boolean {
  const head = f.pull.value.headSha;
  if (head !== f.queue.value.headSha) return false;
  const records = itemMarkersOf({
    issueComments: f.issueComments.value,
    pullComments: f.pullComments.value,
  }).filter(
    (m) =>
      ENDS.includes(m.key) ||
      (m.key.startsWith('verdict-') && m.fields.get('stage') === 'code-review'),
  );
  const latest = records.at(-1);
  return (
    latest !== undefined &&
    records
      .filter((m) => Date.parse(m.createdAt) === Date.parse(latest.createdAt))
      .every((m) => m.key === 'verdict-approved' && sameSha(head, m.fields.get('sha')))
  );
}
function reviewProblem(f: Ready, patterns: readonly string[]): string | undefined {
  if (!approved(f)) return NO_APPROVAL;
  const checks = f.checks.value;
  if (
    !checks.some((c) => c.name === 'review/verdict' && checkStateOf(c) === 'success') ||
    checks.some((c) => checkStateOf(c) === 'failure')
  )
    return 'the checks of the head are not green';
  if (f.mergeState.value.toLowerCase() === 'dirty') return 'the pull request conflicts with main';
  if (f.threads.value !== 0 || f.decision.value === 'CHANGES_REQUESTED')
    return 'a thread is open or a change is requested';
  if (f.paths.value.some((p) => p === UNSAFE || patterns.some((re) => new RegExp(re, 'u').test(p))))
    return PERSON;
  return undefined;
}
export function requeueProblem(f: RequeueFacts, setting: RequeueSetting): string | undefined {
  if (!areKnown(f)) return NOT_KNOWN;
  const p = f.pull.value;
  if (
    p.state !== 'open' ||
    p.draft ||
    !p.trusted ||
    p.headRepository.toLowerCase() !== setting.repository.toLowerCase()
  )
    return 'the pull request is not open, trusted, of this repository and ready';
  return (
    issueProblem(f, setting.now) ??
    queueProblem(f, setting.causes) ??
    reviewProblem(f, setting.personMerges)
  );
}
