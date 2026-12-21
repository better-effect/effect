import { parseJson } from '@better-effect/tools-io';
import type { EffectKind, ResultEffect } from '@better-effect/zf-model';
import {
  checkCloseComment,
  checkLabel,
  checkMarkerBody,
  checkMarkerLine,
  checkNewIssue,
  checkPrBody,
  checkReviewFile,
  checkVerdictStatus,
} from './effect-checks.ts';
import { markerKeyNamed, postedKeys, swapFactsOf } from './effect-gather.ts';
import type { Gathered } from './effect-gather.ts';
import { reviewProblem } from './effect-review.ts';
import type { ReviewRead } from './effect-review.ts';
import type { EffectOf } from './effect-types.ts';
import type { MarkerKey } from './effect-checks.ts';
import {
  approvedVerdict,
  markerKeyOfLine,
  markerRoundOf,
  eventMarkersOf,
} from '@better-effect/zf-process-rules';
import type { TransitionTable } from '@better-effect/zf-process-rules';
import { checkClose, checkSwap, swapStart } from './transitions.ts';
import type { RowCheck } from './transitions.ts';

export interface Refusal {
  readonly why: string;
  readonly invalid: boolean;
  readonly fail: string | undefined;
}
export interface CheckExtras {
  readonly openTitles: readonly string[];
  readonly remoteHasBranch: boolean;
  readonly branchPull: number | undefined;
  readonly prsOpened: number;
  readonly maxPrs: number | null;
  readonly hadIntent: boolean;
  readonly login: string;
  readonly review: ReviewRead | undefined;
}
export interface PlannedVerdict {
  readonly approved: boolean;
  readonly round: number;
}
export interface CheckEnv {
  readonly index: number;
  readonly state: Gathered['facts']['state'];
  readonly g: Gathered;
  readonly body: string;
  readonly before: readonly ResultEffect[];
  readonly table: TransitionTable;
  readonly extras: CheckExtras;
  readonly planned?: PlannedVerdict | undefined;
}
type Verdict = Refusal | undefined;
type Check = (e: ResultEffect, env: CheckEnv) => Verdict;

function refuse(why: string | undefined, invalid = false, fail?: string): Verdict {
  return why === undefined ? undefined : { why, invalid, fail };
}

function fromRow(check: RowCheck): Verdict {
  return check.kind === 'ok' ? undefined : refuse(check.why, check.invalidTransition);
}

function allowedKeysOf(env: CheckEnv): string {
  return [...eventMarkersOf(env.state, env.table)].toSorted().join(', ');
}

function noMarkerWhy(marker: string, env: CheckEnv): string {
  const keys = allowedKeysOf(env);
  const written = markerKeyOfLine(marker);
  const text =
    written === undefined || written === 'never' ? '' : `, it is the first line of ${written}`;
  return `${marker} is no marker${text}; use one of: ${keys}`;
}

function wantedOn(key: MarkerKey | 'none', env: CheckEnv): 'pr' | 'issue' {
  const verdict = key === 'verdict-approved' || key === 'verdict-changes-requested';
  return verdict && (env.state === 'red-review' || env.state === 'code-review') ? 'pr' : 'issue';
}

function checkComment(e: EffectOf<'comment'>, env: CheckEnv, full = true): Verdict {
  const key = e.marker === 'none' ? 'none' : markerKeyNamed(e.marker);
  if (key === undefined) return refuse(noMarkerWhy(e.marker, env));
  if (key !== 'none' && !eventMarkersOf(env.state, env.table).has(key)) {
    return refuse(`${key} is no event of ${env.state}; use one of: ${allowedKeysOf(env)}`);
  }
  const want = wantedOn(key, env);
  if (e.on !== want) return refuse(`${key} goes on the ${want}, not on the ${e.on}`);
  return refuse(
    full ? checkMarkerBody(key, env.body, env.g.facts) : checkMarkerLine(key, env.body),
  );
}

function checkOpenPr(e: EffectOf<'open-pr'>, env: CheckEnv): Verdict {
  const { extras, g } = env;
  if (extras.branchPull !== undefined && !extras.hadIntent) {
    return refuse(`pull request #${String(extras.branchPull)} of the branch is open`);
  }
  if (!extras.remoteHasBranch) return refuse('the branch is not on the remote: push first');
  if (extras.maxPrs !== null && extras.prsOpened >= extras.maxPrs) {
    return refuse('the --max-prs cap is reached', false, 'pr-cap');
  }
  return refuse(checkPrBody(env.body, g.facts, true, e.draft));
}

function jsonOf(text: string): unknown {
  const parsed = parseJson(text);
  return parsed.kind === 'ok' ? parsed.value : undefined;
}

function verdictOf(env: CheckEnv): PlannedVerdict | undefined {
  if (env.planned !== undefined) return env.planned;
  const posted = env.g.markers.findLast(
    (marker) => marker.key === 'verdict-approved' || marker.key === 'verdict-changes-requested',
  );
  const round = posted === undefined ? undefined : markerRoundOf(posted);
  return posted === undefined || round === undefined
    ? undefined
    : { approved: posted.key === 'verdict-approved', round };
}

function checkStatus(e: EffectOf<'verdict-status'>, env: CheckEnv): Verdict {
  const verdict = verdictOf(env);
  return refuse(checkVerdictStatus(e, verdict?.approved, verdict?.round ?? 0, env.g.facts));
}

function verdictIndex(env: CheckEnv): number | undefined {
  const at = env.before.findLastIndex(
    (effect) => effect.kind === 'comment' && effect.marker === 'verdict-approved',
  );
  return at < 0 ? undefined : at;
}

function checkCloseIssue(e: EffectOf<'close-issue'>, env: CheckEnv): Verdict {
  const facts = swapFactsOf(env.g, postedKeys(env.before));
  const row = checkClose(e, env.state, env.table, facts);
  return fromRow(row) ?? refuse(checkCloseComment(e, verdictIndex(env)));
}

function queueBlock(env: CheckEnv): string | undefined {
  const { labels } = env.g.facts;
  if (env.state !== 'merge') return 'a PR is queued in merge';
  if (labels.includes('wait:owner')) return 'an item that waits on a person is not queued';
  return labels.includes('system-change') ? 'a system-change PR is not queued' : undefined;
}

function checkQueue(env: CheckEnv): Verdict {
  const { facts, snapshot } = env.g;
  const blocked = queueBlock(env);
  if (blocked !== undefined) return refuse(blocked);
  const approved = approvedVerdict(env.g.markers, 'code-review')?.fields.get('sha');
  if (approved === undefined || approved !== facts.prHead) {
    return refuse('the head is not the approved sha');
  }
  const state = snapshot.pull?.mergeState.toUpperCase() ?? '';
  if (facts.prDraft === true || state === 'DIRTY') {
    return refuse('a draft or conflicting PR is not queued');
  }
  return refuse(reviewProblem(env.extras.review));
}

function checkDismiss(e: EffectOf<'dismiss-review'>, env: CheckEnv): Verdict {
  if (verdictOf(env)?.approved !== true) {
    return refuse('dismiss a review after an approving verdict');
  }
  const pull = env.g.snapshot.pull;
  if (pull === undefined) return refuse('the item has no pull request');
  const review = pull.reviews.find((each) => each.id === e.review);
  if (review === undefined) return refuse(`review ${String(e.review)} is no review of the PR`);
  if (review.author !== env.extras.login)
    return refuse('only a review of the shared login is dismissed');
  if (review.state !== 'CHANGES_REQUESTED')
    return refuse('only a request-changes review is dismissed');
  return review.commitId === pull.headSha
    ? refuse('a review of the head commit is never dismissed')
    : undefined;
}

function checkEditPrBody(env: CheckEnv): Verdict {
  const found = checkPull(env, (pull) => checkPrBody(env.body, env.g.facts, false, pull.draft));
  if (found !== undefined || env.state !== 'red-review') return found;
  const approved =
    postedKeys(env.before).includes('verdict-approved') ||
    swapFactsOf(env.g, []).evidence.redApprovedOnReady;
  return approved ? undefined : refuse('the RED-SHA line follows an approving red-review verdict');
}

function lastIs(env: CheckEnv, kind: EffectKind, state?: string): boolean {
  const last = env.before.at(-1);
  return (
    last?.kind === kind &&
    (state === undefined || (last.kind === 'verdict-status' && last.state === state))
  );
}

function checkPull(
  env: CheckEnv,
  test: (pr: NonNullable<Gathered['snapshot']['pull']>) => string | undefined,
): Verdict {
  const pull = env.g.snapshot.pull;
  return pull === undefined ? refuse('the item has no pull request') : refuse(test(pull));
}

const CHECKS: Readonly<Partial<Record<EffectKind, Check>>> = Object.freeze({
  comment: (e, env) => (e.kind === 'comment' ? checkComment(e, env) : undefined),
  'swap-state-label': (e, env) =>
    e.kind === 'swap-state-label'
      ? fromRow(checkSwap(e, env.state, env.table, swapFactsOf(env.g, postedKeys(env.before))))
      : undefined,
  'add-label': (e, env) =>
    e.kind === 'add-label' ? refuse(checkLabel('add-label', e.label, env.g.facts)) : undefined,
  'remove-label': (e, env) =>
    e.kind === 'remove-label'
      ? refuse(checkLabel('remove-label', e.label, env.g.facts))
      : undefined,
  'edit-issue-body': (_e, env) =>
    refuse(env.body.trim() === '' ? 'the new body is empty' : undefined),
  'edit-pr-body': (_e, env) => checkEditPrBody(env),
  'open-pr': (e, env) => (e.kind === 'open-pr' ? checkOpenPr(e, env) : undefined),
  'mark-pr-ready': (_e, env) =>
    checkPull(env, (pull) => (pull.draft ? undefined : 'the PR is not a draft')),
  review: (_e, env) => refuse(checkReviewFile(jsonOf(env.body), env.g.facts)),
  'verdict-status': (e, env) => (e.kind === 'verdict-status' ? checkStatus(e, env) : undefined),
  'rerun-verdict': (_e, env) =>
    lastIs(env, 'verdict-status', 'success')
      ? undefined
      : refuse('rerun-verdict follows a success status'),
  'dismiss-review': (e, env) => (e.kind === 'dismiss-review' ? checkDismiss(e, env) : undefined),
  'update-branch': (_e, env) =>
    checkPull(env, (pull) =>
      pull.mergeState.toUpperCase() === 'BEHIND' ? undefined : 'the branch is not behind main',
    ),
  'queue-pr': (_e, env) => checkQueue(env),
  'enqueue-pr': (_e, env) =>
    lastIs(env, 'queue-pr') ? undefined : refuse('enqueue-pr follows queue-pr'),
  'file-issue': (e, env) =>
    e.kind === 'file-issue' ? refuse(checkNewIssue(e, env.extras.openTitles)) : undefined,
  'close-issue': (e, env) => (e.kind === 'close-issue' ? checkCloseIssue(e, env) : undefined),
});

export function checkEffect(effect: ResultEffect, env: CheckEnv): Verdict {
  return CHECKS[effect.kind]?.(effect, env);
}

const EARLY_KINDS: readonly EffectKind[] = Object.freeze([
  'add-label',
  'remove-label',
  'edit-issue-body',
  'rerun-verdict',
  'enqueue-pr',
  'file-issue',
  'verdict-status',
]);

function checkEarlyStatic(effect: ResultEffect, env: CheckEnv): Verdict {
  if (effect.kind === 'comment') return checkComment(effect, env, false);
  if (effect.kind === 'swap-state-label') {
    const row = swapStart(effect, env.state, env.table, swapFactsOf(env.g, []));
    return 'kind' in row ? fromRow(row) : undefined;
  }
  if (effect.kind === 'close-issue') return refuse(checkCloseComment(effect, verdictIndex(env)));
  return EARLY_KINDS.includes(effect.kind) ? checkEffect(effect, env) : undefined;
}

export function checkEarly(effect: ResultEffect, env: CheckEnv, changed: boolean): Verdict {
  return changed ? checkEarlyStatic(effect, env) : checkEffect(effect, env);
}
