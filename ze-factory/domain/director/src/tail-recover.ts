import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isBoolean, isNumber, isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { attempt, isUnsent, RUN_FILES, withBudget } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { parseMarker } from '@better-effect/zf-process-rules';
import type { EndedFacts } from './finish-ended.ts';
import {
  isSettled,
  OWED_NOTICE_FILE,
  owedNoticeOf,
  sendStoredNotice,
} from '@better-effect/zf-effects';
import type { Notice } from '@better-effect/zf-effects';
import { RUNNER_FILE_MAX } from '@better-effect/zf-work-order';
import { keepUnposted, tracePostedEvent } from './finish-post.ts';
import type { PostDeps } from './finish-post.ts';
import {
  closeTail,
  provisionalUsage,
  stepped,
  TAIL_BAD_FILE,
  TAIL_FILE,
  TAIL_VERSION,
  tailKey,
  TRACE_PENDING_FILE,
} from './finish-tail.ts';
import type { TailAt, TailRecord } from './finish-tail.ts';

export const TAIL_MAX_BYTES = 16_384;
export const PENDING_MAX_BYTES = 262_144;
const TEXT_KEYS = Object.freeze(['slot', 'runId', 'outcome', 'at', 'state', 'harness', 'model']);
const NULLABLE_KEYS = Object.freeze(['cause', 'reason']);
const NUMBER_KEYS = Object.freeze(['issue', 'minutes']);
const LEFT: readonly string[] = Object.freeze(['unreadable', 'refused', 'owed']);

export interface RecoverTailsInput {
  readonly roots: readonly string[];
  readonly live: () => ReadonlySet<string>;
  readonly has: (key: string) => boolean;
  readonly start: (key: string, work: Op<void, StateError>) => void;
}

type Marks =
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'read'; readonly trace: boolean; readonly claim: boolean };

function factsIn(value: unknown): EndedFacts | undefined {
  if (!isRecord(value)) return undefined;
  const texts = TEXT_KEYS.every((key) => isString(value[key]));
  const nullable = NULLABLE_KEYS.every((key) => value[key] === null || isString(value[key]));
  const numbers = NUMBER_KEYS.every((key) => isNumber(value[key]));
  if (!texts || !nullable || !numbers) return undefined;
  const text = (key: string): string => String(value[key]);
  const orNull = (key: string): string | null => (value[key] === null ? null : text(key));
  return {
    slot: text('slot'),
    runId: text('runId'),
    issue: Number(value['issue']),
    outcome: text('outcome'),
    cause: orNull('cause'),
    reason: orNull('reason'),
    at: text('at'),
    state: text('state'),
    harness: text('harness'),
    model: text('model'),
    minutes: Number(value['minutes']),
  };
}

export function parseTailRecord(text: string): TailRecord | undefined {
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const row = parsed.value;
  const facts = factsIn(row['facts']);
  const made = row['made'];
  const noWrite = row['noWrite'];
  if (row['v'] !== TAIL_VERSION || facts === undefined) return undefined;
  if (!isBoolean(made) || !isBoolean(noWrite)) return undefined;
  const ended = row['ended'] === true ? { ended: true } : {};
  return { v: TAIL_VERSION, made, noWrite, facts, ...ended };
}

export function isTraceOf(body: string, runID: string): boolean {
  const marker = parseMarker({ id: 0, createdAt: '', body, trusted: true });
  return marker?.kind === 'trace' && marker.run === runID;
}

function marksOf(d: PostDeps, issue: number, runID: string, budgeted: boolean): Op<Marks> {
  return op('tail-recover-marks')(async (ctx) => {
    const read = () => d.tracker.comments(issue);
    const comments = await ctx.use(
      attempt(budgeted ? withBudget(read, { budgets: d.budgets, wait: d.wait }) : read()),
    );
    if (comments.kind === 'failed') return { kind: 'unreadable' };
    const marks = comments.value.flatMap((comment) => {
      const marker = parseMarker(comment);
      return marker?.run === runID ? [marker.kind] : [];
    });
    return { kind: 'read', trace: marks.includes('trace'), claim: marks.includes('claim') };
  });
}

function pendingText(d: PostDeps, dir: string): Op<string | undefined> {
  return op('tail-recover-pending')(async (ctx) => {
    const read = await ctx.use(
      attempt(d.files.readSafe(dir, TRACE_PENDING_FILE, PENDING_MAX_BYTES)),
    );
    return read.kind === 'ok' && read.value.kind === 'text' ? read.value.text : undefined;
  });
}

function ownRun(d: PostDeps, dir: string, runID: string): Op<boolean> {
  return op('tail-recover-own')(async (ctx) => {
    const read = await ctx.use(attempt(d.files.readSafe(dir, RUN_FILES.runId, TAIL_MAX_BYTES)));
    return read.kind === 'ok' && read.value.kind === 'text' && read.value.text.trim() === runID;
  });
}

function refused(d: PostDeps, at: TailAt, why: string): Op<'refused'> {
  return op('tail-recover-refused')(async (ctx): Promise<'refused'> => {
    await ctx.use(attempt(d.files.rename(at.runDir, TAIL_FILE, TAIL_BAD_FILE)));
    d.log.event({
      slot: at.slot,
      runId: at.runId,
      event: 'tail-refused',
      detail: { runId: at.runId, why },
    });
    return 'refused';
  });
}

function postPending(d: PostDeps, at: TailAt, record: TailRecord): Op<string> {
  return op('tail-recover-post')(async (ctx) => {
    const text = await ctx.use(pendingText(d, at.runDir));
    if (text === undefined || !isTraceOf(text, at.runId)) return ctx.use(refused(d, at, 'text'));
    const { issue } = record.facts;
    const marks = await ctx.use(marksOf(d, issue, at.runId, !record.noWrite));
    if (marks.kind === 'unreadable') return 'unreadable';
    if (marks.trace) return 'present';
    if (!marks.claim) return ctx.use(refused(d, at, 'no-claim'));
    const posted = await ctx.use(attempt(d.tracker.postComment(issue, text)));
    if (posted.kind === 'ok') return 'posted';
    await ctx.use(keepUnposted(d, at, posted.error.class, text));
    return isUnsent(posted.error) ? 'owed' : 'kept';
  });
}

export function recoveredTail(d: PostDeps, dir: string, record: TailRecord): Op<void, StateError> {
  return op<{ errors: StateError }>('tail-recovered')(async (ctx) => {
    const startedAt = d.clock.now();
    const at = { slot: record.facts.slot, runId: record.facts.runId, runDir: dir };
    const own = await ctx.use(ownRun(d, dir, at.runId));
    if (!own) {
      await ctx.use(refused(d, at, 'run-id'));
      return;
    }
    const posted = await ctx.use(stepped(d, at, 'post', postPending(d, at, record)));
    if (posted.kind !== 'ok' || LEFT.includes(posted.value)) return;
    if (posted.value !== 'kept') tracePostedEvent(d, at.slot, at.runId);
    const usage = provisionalUsage(d.pricesChecked, record.made);
    const end = { at, facts: record.facts, usage, startedAt, steps: { postMs: posted.ms } };
    const { ended } = record;
    await ctx.use(closeTail(d, { ...end, posted: posted.value, recovered: true, ended }));
  });
}

interface ClosedRun {
  readonly issue: number;
  readonly runId: string;
}

interface ClosedNotice {
  readonly run: ClosedRun;
  readonly notice: Notice;
}

function textIn(d: PostDeps, dir: string, name: string, max: number): Op<string | undefined> {
  return op('tail-recover-text')(async (ctx) => {
    const read = await ctx.use(attempt(d.files.readSafe(dir, name, max)));
    return read.kind === 'ok' && read.value.kind === 'text' ? read.value.text : undefined;
  });
}

function issueIn(text: string | undefined): number | undefined {
  const parsed = parseJson(text ?? '');
  const order = parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value['issue'] : undefined;
  return isRecord(order) && isNumber(order['number']) ? order['number'] : undefined;
}

function closedRunOf(d: PostDeps, dir: string): Op<ClosedRun | undefined> {
  return op('tail-recover-closed-run')(async (ctx) => {
    const runId = await ctx.use(textIn(d, dir, RUN_FILES.runId, TAIL_MAX_BYTES));
    const issue = issueIn(await ctx.use(textIn(d, dir, RUN_FILES.order, RUNNER_FILE_MAX)));
    if (runId === undefined || issue === undefined) return undefined;
    return { issue, runId: runId.trim() };
  });
}

function hasNotice(d: PostDeps, dir: string): Op<boolean> {
  return op('tail-recover-has-notice')(async (ctx) => {
    const read = await ctx.use(attempt(d.files.readSafe(dir, OWED_NOTICE_FILE, TAIL_MAX_BYTES)));
    return read.kind === 'ok' && read.value.kind !== 'missing';
  });
}

function owedOf(d: PostDeps, dir: string): Op<ClosedNotice | undefined> {
  return op('tail-recover-owed')(async (ctx) => {
    const run = await ctx.use(closedRunOf(d, dir));
    const stored = run === undefined ? undefined : await ctx.use(owedNoticeOf(d, dir, run));
    if (run !== undefined && stored?.kind === 'notice') return { run, notice: stored.notice };
    d.log.event({ event: 'owed-notice-ignored', detail: { dir, why: stored?.kind ?? 'no-run' } });
    return undefined;
  });
}

function recoverNotice(d: PostDeps, input: RecoverTailsInput, dir: string): Op<void> {
  return op('tail-recover-notice')(async (ctx) => {
    if (input.live().has(dir) || !(await ctx.use(hasNotice(d, dir)))) return;
    const owed = await ctx.use(owedOf(d, dir));
    if (owed === undefined || isSettled(owed.notice)) return;
    const key = `notice:${owed.run.runId}`;
    if (!input.has(key)) input.start(key, sendStoredNotice(d, dir, owed.run));
  });
}

function recoverOne(d: PostDeps, input: RecoverTailsInput, dir: string): Op<number> {
  return op('tail-recover-one')(async (ctx) => {
    if (input.live().has(dir)) return 0;
    const read = await ctx.use(attempt(d.files.readSafe(dir, TAIL_FILE, TAIL_MAX_BYTES)));
    if (read.kind !== 'ok' || read.value.kind === 'missing') return 0;
    const record = read.value.kind === 'text' ? parseTailRecord(read.value.text) : undefined;
    if (record === undefined) {
      await ctx.use(attempt(d.files.rename(dir, TAIL_FILE, TAIL_BAD_FILE)));
      d.log.event({ event: 'tail-unreadable', detail: { dir } });
      return 0;
    }
    const key = tailKey(record.facts.runId);
    if (input.has(key)) return 0;
    input.start(key, recoveredTail(d, dir, record));
    return 1;
  });
}

export function recoverTails(d: PostDeps, input: RecoverTailsInput): Op<number> {
  return op('tail-recover')(async (ctx) => {
    let count = 0;
    for (const root of input.roots) {
      const rows = await ctx.use(settle(d.files.listRuns(root)));
      if (rows.kind !== 'ok') continue;
      for (const row of rows.value) {
        await ctx.use(recoverNotice(d, input, row.dir));
        count += await ctx.use(recoverOne(d, input, row.dir));
      }
    }
    d.log.event({ event: 'tails-recovered', detail: { count } });
    return count;
  });
}
