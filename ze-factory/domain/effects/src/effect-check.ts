import { parseJson } from '@better-effect/tools-io';
import type { EffectKind, ResultEffect } from '@better-effect/zf-model';
import {
  checkCloseComment,
  checkMarkerBody,
  checkMarkerLine,
  checkNewIssue,
  checkPrBody,
  checkReviewFile,
  checkVerdictStatus,
  expectedVerdictRound,
  isReviewStage,
} from './effect-checks.ts';
import type { AskerCheck } from './effect-checks.ts';
import { classProblem } from './effect-finding-class.ts';
import { checkLabel } from './effect-labels.ts';
import { markerKeyNamed, postedKeys, swapFactsOf } from './effect-gather.ts';
import type { Gathered } from './effect-gather.ts';
import { draftHandOffProblem } from './effect-draft.ts';
import { reviewOnlyFailure } from './effect-failed-check.ts';
import { reviewProblem } from './effect-review.ts';
import { threadProblem } from './effect-thread.ts';
import type { ThreadRead } from './effect-thread.ts';
import type { ReviewRead } from './effect-review.ts';
import { isThread } from './effect-kinds.ts';
import type { EffectOf } from './effect-types.ts';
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
  readonly threads?: ThreadRead | undefined;
  readonly findings?: readonly string[];
  readonly checkAsker?: boolean;
}
export interface PlannedVerdict {
  readonly approved: boolean;
  readonly round: number;
}
export interface CheckEnv {
  readonly index: number;
  readonly pull?: number | undefined;
  readonly state: Gathered['facts']['state'];
  readonly g: Gathered;
  readonly body: string;
  readonly before: readonly ResultEffect[];
  readonly all?: readonly ResultEffect[];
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

const READY_KEYS: readonly string[] = Object.freeze(['tests-ready', 'implementation-ready']);
const UNPUSHED_WHY =
  'the run has commits that are not pushed: put a push effect before this marker';

function unpushedWhy(key: string, env: CheckEnv): string | undefined {
  const pushed = env.before.some((effect) => effect.kind === 'push');
  return READY_KEYS.includes(key) && env.g.facts.unpushed && !pushed ? UNPUSHED_WHY : undefined;
}

function findingWhy(e: EffectOf<'comment'>, env: CheckEnv): string | undefined {
  const { state } = env;
  if (e.marker !== 'verdict-changes-requested' || !isReviewStage(state)) return undefined;
  const round = expectedVerdictRound(env.g.markers, state);
  return classProblem(round, [env.body, ...(env.extras.findings ?? [])]);
}

function checkComment(e: EffectOf<'comment'>, env: CheckEnv, full = true): Verdict {
  const key = e.marker === 'none' ? 'none' : markerKeyNamed(e.marker);
  if (key === undefined) return refuse(noMarkerWhy(e.marker, env));
  if (key !== 'none' && !eventMarkersOf(env.state, env.table).has(key)) {
    return refuse(`${key} is no event of ${env.state}; use one of: ${allowedKeysOf(env)}`);
  }
  const line = checkMarkerLine(key, env.body);
  if (line !== undefined) return refuse(line);
  return refuse(
    unpushedWhy(key, env) ??
      reviewOnlyFailure(key, env.state, env.g) ??
      (full ? checkMarkerBody(key, env.body, env.g.facts) : undefined),
  );
}

function checkCommentAndFindings(e: EffectOf<'comment'>, env: CheckEnv, full = true): Verdict {
  return checkComment(e, env, full) ?? refuse(findingWhy(e, env));
}

function checkOpenPr(e: EffectOf<'open-pr'>, env: CheckEnv): Verdict {
  const { extras, g } = env;
  if (extras.branchPull !== undefined && !extras.hadIntent) {
    return refuse(`pull request #${String(extras.branchPull)} of the branch is open`);
  }
  if (!extras.remoteHasBranch)
    return refuse(
      'the branch is not on the remote: add the effect `push` before this effect, and do not run `git push`',
    );
  if (extras.maxPrs !== null && extras.prsOpened >= extras.maxPrs) {
    return refuse('the --max-prs cap is reached', false, 'pr-cap');
  }
  return refuse(checkPrBody(env.body, g.facts, true, e.draft));
}

function jsonOf(text: string): unknown {
  const parsed = parseJson(text);
  return parsed.kind === 'ok' ? parsed.value : undefined;
}

export function verdictFrom(
  g: Gathered,
  planned: PlannedVerdict | undefined,
): PlannedVerdict | undefined {
  if (planned !== undefined) return planned;
  const posted = g.markers.findLast(
    (marker) => marker.key === 'verdict-approved' || marker.key === 'verdict-changes-requested',
  );
  const round = posted === undefined ? undefined : markerRoundOf(posted);
  return posted === undefined || round === undefined
    ? undefined
    : { approved: posted.key === 'verdict-approved', round };
}

function verdictOf(env: CheckEnv): PlannedVerdict | undefined {
  return verdictFrom(env.g, env.planned);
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

function checkThread(e: ResultEffect, env: CheckEnv): Verdict {
  return isThread(e)
    ? refuse(
        threadProblem(e, env.pull ?? env.g.snapshot.pull?.number, env.extras.threads, env.body),
      )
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

export const NO_PULL_WHY =
  'a hand-off to red-review needs the draft PR, and the item has none: add the effect `open-pr` with `draft` true after the effect `push` and before this swap (`ai-sdlc/responsibilities/red/open-the-draft-pr.md`)';

function noPullWhy(e: EffectOf<'swap-state-label'>, env: CheckEnv): Verdict {
  const needed = e.row === 'red-handoff' && e.to === 'red-review' && env.state === 'red';
  const opened = env.before.some((effect) => effect.kind === 'open-pr');
  return needed && env.g.snapshot.pull === undefined && !opened ? refuse(NO_PULL_WHY) : undefined;
}

export const UPDATE_SETTLED: readonly string[] = Object.freeze([
  'BEHIND',
  'CLEAN',
  'UNSTABLE',
  'HAS_HOOKS',
]);

function askerCheckOf(env: CheckEnv): AskerCheck | undefined {
  return env.extras.checkAsker === true
    ? { vendor: env.g.facts.vendor, body: env.body }
    : undefined;
}

const CHECKS: Readonly<Partial<Record<EffectKind, Check>>> = Object.freeze({
  comment: (e, env) => (e.kind === 'comment' ? checkCommentAndFindings(e, env) : undefined),
  'swap-state-label': (e, env) =>
    e.kind === 'swap-state-label'
      ? (noPullWhy(e, env) ??
        fromRow(checkSwap(e, env.state, env.table, swapFactsOf(env.g, postedKeys(env.before)))))
      : undefined,
  'add-label': (e, env) =>
    e.kind === 'add-label'
      ? refuse(checkLabel('add-label', e.label, env.g.facts, env.before))
      : undefined,
  'remove-label': (e, env) =>
    e.kind === 'remove-label'
      ? refuse(checkLabel('remove-label', e.label, env.g.facts, env.before))
      : undefined,
  'edit-issue-body': (_e, env) =>
    refuse(env.body.trim() === '' ? 'the new body is empty' : undefined),
  'edit-pr-body': (_e, env) => checkEditPrBody(env),
  'open-pr': (e, env) => (e.kind === 'open-pr' ? checkOpenPr(e, env) : undefined),
  'mark-pr-ready': (_e, env) => checkPull(env, () => undefined),
  'convert-pr-to-draft': (_e, env) =>
    checkPull(
      env,
      (pull) =>
        (pull.state === 'open' ? undefined : 'the PR is not open') ??
        draftHandOffProblem(env.state, env.all ?? env.before, env.index),
    ),
  'reply-thread': checkThread,
  'resolve-thread': checkThread,
  'reopen-thread': checkThread,
  review: (_e, env) => refuse(checkReviewFile(jsonOf(env.body), env.g.facts)),
  'verdict-status': (e, env) => (e.kind === 'verdict-status' ? checkStatus(e, env) : undefined),
  'rerun-failed-jobs': (e, env) =>
    e.kind === 'rerun-failed-jobs'
      ? checkPull(env, (pull) =>
          pull.checks.some((check) => check.runId === e.run)
            ? undefined
            : `run ${String(e.run)} is no check run of the PR head`,
        )
      : undefined,
  'rerun-verdict': (_e, env) =>
    lastIs(env, 'verdict-status', 'success')
      ? undefined
      : refuse('rerun-verdict follows a success status'),
  'dismiss-review': (e, env) => (e.kind === 'dismiss-review' ? checkDismiss(e, env) : undefined),
  'update-branch': (_e, env) =>
    checkPull(env, (pull) =>
      UPDATE_SETTLED.includes(pull.mergeState.toUpperCase())
        ? undefined
        : 'the branch is not behind main',
    ),
  'queue-pr': (_e, env) => checkQueue(env),
  'enqueue-pr': (_e, env) =>
    lastIs(env, 'queue-pr') ? undefined : refuse('enqueue-pr follows queue-pr'),
  'file-issue': (e, env) =>
    e.kind === 'file-issue'
      ? refuse(checkNewIssue(e, env.extras.openTitles, askerCheckOf(env)))
      : undefined,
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
  'convert-pr-to-draft',
  'reply-thread',
  'resolve-thread',
  'reopen-thread',
]);

function checkEarlyStatic(effect: ResultEffect, env: CheckEnv): Verdict {
  if (effect.kind === 'comment') return checkCommentAndFindings(effect, env, false);
  if (effect.kind === 'swap-state-label') {
    const row = swapStart(effect, env.state, env.table, swapFactsOf(env.g, []));
    return noPullWhy(effect, env) ?? ('kind' in row ? fromRow(row) : undefined);
  }
  if (effect.kind === 'close-issue') return refuse(checkCloseComment(effect, verdictIndex(env)));
  return EARLY_KINDS.includes(effect.kind) ? checkEffect(effect, env) : undefined;
}

export function checkEarly(effect: ResultEffect, env: CheckEnv, changed: boolean): Verdict {
  return changed ? checkEarlyStatic(effect, env) : checkEffect(effect, env);
}
