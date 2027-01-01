import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { PRIORITY_ORDER, parkedP3 } from '@better-effect/tools-pick';
import {
  staysParked,
  PERSON_BUILT,
  STAGE_EVENT_KEYS,
  UNSTAGED_EXCLUDED_LABELS,
} from '@better-effect/zf-claims';
import { tried } from '@better-effect/zf-model';
import type { BoardIssue } from '@better-effect/zf-model';
import { STAGE_PREFIX, isEventTitle, markerKeyOfLine } from '@better-effect/zf-process-rules';
import { mayOf } from '@better-effect/zf-ports';
import type {
  HeldItem,
  HeldItems,
  IssueTrackerPort,
  Log,
  TrackerPacing,
} from '@better-effect/zf-ports';
import { firstLineOf, oneLineOf } from '@better-effect/zf-job-contract';
import type {
  DeferReason,
  IntakeDeferred,
  IntakeSkipped,
  IntakeTake,
  IntakeTaken,
  SkipReason,
} from './intake-types.ts';
import { digestOf } from './intake-memory.ts';

export const PLAN_LABEL = `${STAGE_PREFIX}plan`;
export const ATTEMPT_FACTOR = 2;
export const FAILED_IN_ROW = 2;
export const TAKEN_EVENT = 'intake-taken';
export const FAILED_EVENT = 'intake-take-failed';
export const CONFLICT_EVENT = 'intake-take-conflict';
export const ERROR_MAX = 200;
export const DEFER_TITLE_MAX = 120;
export const DEFER_LABEL_MAX = 60;
export const DEFER_LABELS_MAX = 12;

const OWNER_BUILDS = Object.freeze(/\b(?:owner|a person) (?:builds|will build|implements)\b/iu);
const BODY_KIND = Object.freeze(
  /\b(?:release work|tracking (?:issue|page)|decision issue|this epic)\b/iu,
);

export interface TakePorts {
  readonly tracker: Pick<
    IssueTrackerPort,
    'issue' | 'comments' | 'dependencies' | 'dependents' | 'addLabel'
  > &
    Pick<TrackerPacing, 'heldItems' | 'budget'>;
  readonly log: Log;
}
export interface TakeGuard {
  readonly skipsEvents?: boolean;
  readonly classifyFrom?: number | undefined;
}
export interface TakeInput extends TakeGuard {
  readonly pool: readonly BoardIssue[];
  readonly room: number;
  readonly mayGoOn?: () => boolean;
  readonly batch?: number;
  readonly isRead?: (issue: BoardIssue) => boolean;
}

export type Verdict =
  | { readonly kind: 'taken' }
  | { readonly kind: 'skipped'; readonly why: SkipReason }
  | { readonly kind: 'failed'; readonly why: string; readonly skip?: SkipReason };
interface Facts {
  readonly title: string;
  readonly labels: readonly string[];
  readonly body: string;
}

export function hasPriority(labels: readonly string[]): boolean {
  return PRIORITY_ORDER.some((name) => labels.includes(name));
}

export function deferReasonOf(facts: Facts): DeferReason | undefined {
  if (!hasPriority(facts.labels)) return 'no-priority';
  const text = `${facts.title}\n${facts.body}`;
  if (PERSON_BUILT.test(text) || OWNER_BUILDS.test(text)) return 'body-says-person';
  return BODY_KIND.test(text) ? 'body-says-kind' : undefined;
}

export function unstaged(labels: readonly string[]): boolean {
  return !labels.some(
    (label) => label.startsWith(STAGE_PREFIX) || UNSTAGED_EXCLUDED_LABELS.includes(label),
  );
}

export function deferredOf(issue: BoardIssue, why: DeferReason): IntakeDeferred {
  return {
    number: issue.number,
    title: oneLineOf(issue.title, DEFER_TITLE_MAX),
    labels: issue.labels
      .slice(0, DEFER_LABELS_MAX)
      .map((label) => oneLineOf(label, DEFER_LABEL_MAX)),
    why,
  };
}

function errorOf(message: string): string {
  return firstLineOf(message, ERROR_MAX);
}

function sameClassification(issue: BoardIssue, fresh: Facts, start: number | undefined): boolean {
  return (
    start === undefined ||
    Date.parse(issue.createdAt) < start ||
    digestOf(issue) === digestOf(fresh)
  );
}

function recheck(
  ports: TakePorts,
  issue: BoardIssue,
  known: HeldItem | undefined,
  { skipsEvents = false, classifyFrom }: TakeGuard,
): Op<Verdict | undefined> {
  return op('intake-recheck')(async (ctx): Promise<Verdict | undefined> => {
    const read =
      known === undefined
        ? await ctx.use(tried(mayOf(ports.tracker).issue(issue.number)))
        : ({ ok: true, value: known.issue } as const);
    if (!read.ok) return { kind: 'failed', why: errorOf(read.error.message) };
    const fresh = read.value;
    const event = skipsEvents && isEventTitle(fresh.title);
    const same =
      fresh.state === 'open' &&
      unstaged(fresh.labels) &&
      !event &&
      sameClassification(issue, fresh, classifyFrom);
    if (!same || deferReasonOf(fresh) !== undefined) return { kind: 'skipped', why: 'changed' };
    return (await ctx.use(staysParked(ports.tracker, fresh)))
      ? { kind: 'skipped', why: 'parked' }
      : undefined;
  });
}

function dependencyCheck(
  ports: TakePorts,
  number: number,
  known: HeldItem['blockers'],
): Op<Verdict | undefined> {
  return op('intake-dependency-check')(async (ctx): Promise<Verdict | undefined> => {
    const read =
      known === undefined
        ? await ctx.use(tried(mayOf(ports.tracker).dependencies(number)))
        : ({ ok: true, value: known } as const);
    if (!read.ok) return { kind: 'failed', why: errorOf(read.error.message) };
    return read.value.some((blocker) => blocker.open)
      ? { kind: 'skipped', why: 'open-dependency' }
      : undefined;
  });
}

function historyCheck(
  ports: TakePorts,
  number: number,
  known: HeldItem['comments'],
): Op<Verdict | undefined> {
  return op('intake-history-check')(async (ctx): Promise<Verdict | undefined> => {
    const read =
      known === undefined
        ? await ctx.use(tried(mayOf(ports.tracker).comments(number)))
        : ({ ok: true, value: known } as const);
    if (!read.ok) return { kind: 'failed', why: errorOf(read.error.message) };
    const staged = read.value.some((comment) => {
      if (!comment.trusted) return false;
      const key = markerKeyOfLine(comment.body.split('\n', 1)[0]?.trim() ?? '');
      return key !== undefined && STAGE_EVENT_KEYS.includes(key);
    });
    return staged ? { kind: 'skipped', why: 'stage-history' } : undefined;
  });
}

function writeAndVerify(ports: TakePorts, number: number): Op<Verdict> {
  return op('intake-write-label')(async (ctx): Promise<Verdict> => {
    const wrote = await ctx.use(tried(ports.tracker.addLabel(number, PLAN_LABEL)));
    if (!wrote.ok) {
      return { kind: 'failed', why: errorOf(wrote.error.message), skip: 'write-failed' };
    }
    const back = await ctx.use(tried(ports.tracker.issue(number)));
    if (!back.ok) return { kind: 'failed', why: errorOf(back.error.message), skip: 'read-back' };
    const stages = back.value.labels.filter((label) => label.startsWith(STAGE_PREFIX));
    if (stages.length === 1 && stages[0] === PLAN_LABEL) return { kind: 'taken' };
    ports.log.event({ event: CONFLICT_EVENT, detail: { issue: number, stages: stages.length } });
    return { kind: 'skipped', why: 'read-back' };
  });
}

export function takeOne(
  ports: TakePorts,
  issue: BoardIssue,
  known?: HeldItem,
  guard: TakeGuard = {},
): Op<Verdict> {
  return op('intake-take-one')(async (ctx): Promise<Verdict> => {
    const checks = [
      () => recheck(ports, issue, known, guard),
      () => dependencyCheck(ports, issue.number, known?.blockers),
      () => historyCheck(ports, issue.number, known?.comments),
    ];
    for (const check of checks) {
      const stopped = await ctx.use(check());
      if (stopped !== undefined) return stopped;
    }
    return ctx.use(writeAndVerify(ports, issue.number));
  });
}

interface Walk {
  readonly taken: IntakeTaken[];
  readonly deferred: IntakeDeferred[];
  readonly skipped: IntakeSkipped[];
  attempts: number;
  counted: number;
}

function noteVerdict(walk: Walk, number: number, verdict: Verdict): void {
  if (verdict.kind === 'taken') {
    walk.taken.push({ number });
    return;
  }
  const why = verdict.kind === 'skipped' ? verdict.why : verdict.skip;
  if (why !== undefined) walk.skipped.push({ number, why });
}

function logResult(ports: TakePorts, walk: Walk): void {
  ports.log.event({
    event: TAKEN_EVENT,
    detail: {
      taken: walk.taken.map((entry) => entry.number),
      deferred: walk.deferred.length,
      skipped: walk.skipped.length,
    },
  });
}

function unblocks(issue: BoardIssue): boolean {
  return issue.blocking > 0;
}

function hasRoom(issue: BoardIssue, walk: Walk, { room, mayGoOn }: TakeInput): boolean {
  if (parkedP3(issue) || mayGoOn?.() === false) return false;
  if (unblocks(issue)) return true;
  return walk.counted < room && walk.attempts < room * ATTEMPT_FACTOR;
}

function noteTried(walk: Walk, issue: BoardIssue, verdict: Verdict): void {
  if (unblocks(issue) || (verdict.kind === 'skipped' && verdict.why === 'parked')) return;
  walk.attempts += 1;
  if (verdict.kind === 'taken') walk.counted += 1;
}

const NO_ITEMS: ReadonlyMap<number, HeldItem> = new Map();

export interface BatchPorts {
  readonly tracker: Pick<TrackerPacing, 'heldItems' | 'budget'>;
}

export function itemsRead(ports: BatchPorts, numbers: readonly number[]): Op<HeldItems> {
  return op('intake-items-read')(async (ctx) => {
    const { heldItems, budget } = ports.tracker;
    const level = budget?.()?.level ?? 'ok';
    if (heldItems === undefined || level === 'no-claims' || level === 'first-only') return NO_ITEMS;
    const read = await ctx.use(settle(heldItems(numbers, { blockers: numbers })));
    return read.kind === 'ok' ? read.value : NO_ITEMS;
  });
}

type KnownOf = (issue: BoardIssue) => Op<HeldItem | undefined>;

function knownItems(ports: TakePorts, { pool, batch = 0 }: TakeInput): KnownOf {
  const asked = new Set<number>();
  let items = NO_ITEMS;
  return (issue) =>
    op('intake-known-item')(async (ctx) => {
      if (batch <= 0) return undefined;
      if (!asked.has(issue.number)) {
        const numbers = pool
          .slice(pool.indexOf(issue))
          .filter((each) => !parkedP3(each) && deferReasonOf(each) === undefined)
          .slice(0, batch)
          .map((each) => each.number);
        for (const number of numbers) asked.add(number);
        items = await ctx.use(itemsRead(ports, numbers));
      }
      return items.get(issue.number);
    });
}

function failuresOf(
  ports: TakePorts,
  { batch = 0 }: TakeInput,
): (issue: BoardIssue, verdict: Verdict) => boolean {
  const most = batch > 0 ? FAILED_IN_ROW : 1;
  let inRow = 0;
  return (issue, verdict) => {
    inRow = verdict.kind === 'failed' ? inRow + 1 : 0;
    if (verdict.kind === 'failed') {
      ports.log.event({ event: FAILED_EVENT, detail: { issue: issue.number, why: verdict.why } });
    }
    return inRow >= most;
  };
}

function shouldDefer(ports: TakePorts, input: TakeInput, issue: BoardIssue): Op<boolean> {
  return op('intake-defer')(
    async (ctx) =>
      input.isRead?.(issue) !== true && !(await ctx.use(staysParked(ports.tracker, issue))),
  );
}

export function takeIntake(ports: TakePorts, input: TakeInput): Op<IntakeTake> {
  return op('intake-take')(async (ctx): Promise<IntakeTake> => {
    const walk: Walk = { taken: [], deferred: [], skipped: [], attempts: 0, counted: 0 };
    const knownOf = knownItems(ports, input);
    const isDown = failuresOf(ports, input);
    for (const issue of input.pool) {
      if (!hasRoom(issue, walk, input)) continue;
      const why = deferReasonOf(issue);
      if (why !== undefined) {
        if (await ctx.use(shouldDefer(ports, input, issue)))
          walk.deferred.push(deferredOf(issue, why));
        continue;
      }
      const verdict = await ctx.use(takeOne(ports, issue, await ctx.use(knownOf(issue)), input));
      noteTried(walk, issue, verdict);
      noteVerdict(walk, issue.number, verdict);
      if (isDown(issue, verdict)) break;
    }
    if (walk.taken.length > 0 || walk.deferred.length > 0 || walk.skipped.length > 0) {
      logResult(ports, walk);
    }
    const left = Math.max(0, input.room - walk.taken.length);
    return {
      taken: walk.taken,
      deferred: walk.deferred.slice(0, left),
      skipped: walk.skipped,
    };
  });
}
