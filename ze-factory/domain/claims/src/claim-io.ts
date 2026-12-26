import { op, panic, settle } from '@better-effect/kernel';
import type { Clock, Op, Result } from '@better-effect/kernel';
import type { Blocker } from '@better-effect/tools-pick';
import type {
  ItemSnapshot,
  TrackerComment,
  TrackerError,
  Independence,
  RetryBudget,
  Skip,
  WorkState,
} from '@better-effect/zf-model';
import type { SlotWorker } from '@better-effect/zf-eligibility';
import { parseMarker } from '@better-effect/zf-process-rules';
import type { ParsedMarker } from '@better-effect/zf-process-rules';
import type {
  ClaimRefReads,
  ClaimRefsPort,
  GitPort,
  IssueTrackerPort,
  Log,
  PullRequestPort,
  RunFolderPort,
} from '@better-effect/zf-ports';
import { withBudget } from '@better-effect/zf-model';
import type { StateCell } from '@better-effect/zf-state';
import type { Claimed, MainHeadMemory } from './claim-types.ts';

export const CLAIM_STEP = 'claim-an-item';
export const CLAIM_WAIT_MS = 2000;
const REF_PREFIX = 'refs/heads/';

export interface ClaimPorts {
  readonly tracker: IssueTrackerPort & ClaimRefsPort & ClaimRefReads & PullRequestPort;
  readonly git: GitPort;
  readonly files: RunFolderPort;
  readonly clock: Clock;
  readonly log: Log;
  readonly state: StateCell;
  readonly retry: RetryBudget;
  readonly leaseMs: number;
  readonly waitOf: (failure: TrackerError, attempt: number) => number;
  readonly mainHead?: MainHeadMemory;
  readonly login?: string;
  readonly createsAfter?: number;
  readonly onLimit?: (failure: TrackerError) => void;
}

export type Got<A> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly error: TrackerError };

function gotOf<A>(result: Result<A, TrackerError>): Got<A> {
  switch (result.kind) {
    case 'ok':
      return { ok: true, value: result.value };
    case 'failure':
      return { ok: false, error: result.error };
    case 'defect':
      return panic(result.defect);
    case 'aborted':
      return panic(result.reason);
    default:
      return result satisfies never;
  }
}

export type BudgetPorts = Pick<ClaimPorts, 'retry' | 'waitOf' | 'onLimit'>;

export function noteLimit(ports: Pick<ClaimPorts, 'onLimit'>, failure: TrackerError): void {
  if (failure.class === 'rate-limited') ports.onLimit?.(failure);
}

export function limitedOnce<P extends BudgetPorts>(ports: P): P {
  return { ...ports, retry: { ...ports.retry, 'rate-limited': 1 } };
}

export function tried<A>(
  ports: BudgetPorts,
  make: () => Op<A, TrackerError>,
  ambiguousRetries = true,
): Op<Got<A>> {
  const budgets: RetryBudget = ambiguousRetries
    ? ports.retry
    : { ...ports.retry, 'ambiguous-write': 1 };
  const wait = (failure: TrackerError, attempt: number): number => {
    noteLimit(ports, failure);
    return ports.waitOf(failure, attempt);
  };
  return op('claim-tried')(async (ctx) => {
    const result = await ctx.use(settle(withBudget(make, { budgets, wait })));
    if (result.kind === 'failure') noteLimit(ports, result.error);
    return gotOf<A>(result);
  });
}

export function markersOf(comments: readonly TrackerComment[]): readonly ParsedMarker[] {
  return comments.flatMap((comment) => {
    const marker = parseMarker({
      id: comment.id,
      createdAt: comment.createdAt,
      updatedAt: comment.updatedAt,
      body: comment.body,
      trusted: comment.trusted,
    });
    return marker === undefined ? [] : [marker];
  });
}

export function refIsIn(refs: readonly string[], ref: string): boolean {
  const full = ref.startsWith(REF_PREFIX) ? ref : `${REF_PREFIX}${ref}`;
  return refs.some((each) => each === ref || each === full);
}

export function stageLabelOf(state: WorkState): string {
  return `stage:${state}`;
}

export function giveBackRef(ports: ClaimPorts, ref: string): Op<'deleted' | 'gone' | 'failed'> {
  return op('claim-give-back')(async (ctx) => {
    const got = await ctx.use(tried(limitedOnce(ports), () => ports.tracker.deleteRef(ref)));
    return got.ok ? got.value : 'failed';
  });
}

export function refAfterLoss(
  ownState: WorkState,
  holder: { readonly stage: string } | undefined,
): 'delete-own' | 'keep' {
  return holder !== undefined && holder.stage !== ownState ? 'delete-own' : 'keep';
}

const LEADING_LIST: Readonly<RegExp> = Object.freeze(/^(?:[\s,;·+[\]]|and\b|or\b|#\d+)*/iu);

function boldList(rest: string): string {
  return LEADING_LIST.exec(rest.replaceAll(/\([^()]*\)/gu, ''))?.[0] ?? '';
}

export function dependsOnLine(body: string): readonly number[] {
  const plain = [...body.matchAll(/^depends on\b.*$/gimu)].map((line) => line[0]);
  const bold = [...body.matchAll(/^[ \t]*(?:[-*][ \t]+)?\*\*depends on:?\*\*:?(.*)$/gimu)].map(
    (line) => boldList(line[1] ?? ''),
  );
  const found = [...plain, ...bold].flatMap((text) => [...text.matchAll(/#(\d+)/gu)]);
  return [...new Set(found.map((each) => Number(each[1])))];
}

const MISSING_TEXT: Readonly<RegExp> = Object.freeze(/not found|could not resolve to an?/iu);

function isMissing(error: TrackerError): boolean {
  return error.status === 404 || MISSING_TEXT.test(error.message);
}

function dependencySkipped(
  ports: ClaimPorts,
  input: { readonly issue: number; readonly number: number; readonly why: 'missing' | 'cycle' },
): void {
  ports.log.event({
    event: 'dependency-skipped',
    detail: { issue: input.issue, number: input.number, why: input.why },
  });
}

export function repairDependencyGap(
  ports: ClaimPorts,
  issue: number,
  body: string,
  blockers: readonly Blocker[],
): Op<'none' | 'added' | 'unknown'> {
  return op('claim-repair-dependency')(async (ctx) => {
    const known = new Set(blockers.map((blocker) => blocker.number));
    const missing = dependsOnLine(body).filter((number) => !known.has(number));
    let added = false;
    for (const number of missing) {
      const read = await ctx.use(tried(ports, () => ports.tracker.issue(number)));
      if (!read.ok && isMissing(read.error)) {
        dependencySkipped(ports, { issue, number, why: 'missing' });
        continue;
      }
      if (!read.ok) return 'unknown';
      if (read.value.state !== 'open') continue;
      const wrote = await ctx.use(tried(ports, () => ports.tracker.addDependency(issue, number)));
      if (!wrote.ok) return 'unknown';
      if (wrote.value === 'cycle') {
        dependencySkipped(ports, { issue, number, why: 'cycle' });
        continue;
      }
      added = true;
    }
    return added ? 'added' : 'none';
  });
}

export function byAge(
  a: { readonly createdAt: string; readonly id: number },
  b: { readonly createdAt: string; readonly id: number },
): number {
  const gap = Date.parse(a.createdAt) - Date.parse(b.createdAt);
  return gap === 0 ? a.id - b.id : gap;
}

export interface ClaimInput {
  readonly slot: string;
  readonly worker: SlotWorker;
  readonly issue: number;
  readonly state: WorkState;
  readonly pull: number | undefined;
  readonly mode: 'fresh' | 'takeover';
  readonly seenClaimId: number | undefined;
  readonly independence: Independence | null;
  readonly snapshot: ItemSnapshot;
  readonly runId?: string;
}
export interface ClaimLimit {
  readonly waitMs: number | undefined;
}

export function limitOf(error: TrackerError): ClaimLimit | undefined {
  return error.class === 'rate-limited' ? { waitMs: error.retryAfterMs } : undefined;
}

export function limitedBy(result: ClaimResult, limited: ClaimLimit | undefined): ClaimResult {
  return result.kind === 'rejected' && limited !== undefined ? { ...result, limited } : result;
}

export type ClaimResult =
  | { readonly kind: 'claimed'; readonly claimed: Claimed }
  | ({ readonly kind: 'rejected'; readonly limited?: ClaimLimit } & Skip)
  | { readonly kind: 'pending'; readonly why: string }
  | { readonly kind: 'own-untrusted'; readonly why: string }
  | { readonly kind: 'lost'; readonly runId: string; readonly why: string };
