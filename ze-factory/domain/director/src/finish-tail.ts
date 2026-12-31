import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { gapUsage, messageOf, noSessionUsage } from '@better-effect/zf-model';
import type { StateError, Usage } from '@better-effect/zf-model';
import type { Held } from './finish-common.ts';
import { endedFactsOf, logEnded } from './finish-ended.ts';
import type { EndedFacts } from './finish-ended.ts';
import {
  postBody,
  postTrace,
  tracePostedEvent,
  traceTextOf,
  TRACE_UNPOSTED_FILE,
} from './finish-post.ts';
import type { PostDeps } from './finish-post.ts';
import type { CloseInput } from './finish-types.ts';
import { usageOfEnding } from './finish-usage.ts';
import type { WorktreeEnd } from './finish-worktree.ts';

export const TAIL_FILE = 'tail.json';
export const TAIL_DONE_FILE = 'tail-done.json';
export const TAIL_BAD_FILE = 'tail-bad.json';
export const TRACE_PENDING_FILE = 'trace-pending.md';
export const TAIL_VERSION = 1;
const WHY_MAX = 300;

export interface TailRecord {
  readonly v: typeof TAIL_VERSION;
  readonly made: boolean;
  readonly noWrite: boolean;
  readonly facts: EndedFacts;
  readonly ended?: boolean;
}

export interface TailAt {
  readonly slot: string;
  readonly runId: string;
  readonly runDir: string;
}

export type Stepped<A> =
  | { readonly kind: 'ok'; readonly value: A; readonly ms: number }
  | { readonly kind: 'failed'; readonly ms: number }
  | { readonly kind: 'aborted'; readonly ms: number };

export interface TailEnd {
  readonly at: TailAt;
  readonly facts: EndedFacts;
  readonly usage: Usage;
  readonly startedAt: number;
  readonly steps: Readonly<Record<string, number>>;
  readonly posted: string;
  readonly recovered: boolean;
  readonly ended?: boolean | undefined;
}

type LateEnds = Op<readonly WorktreeEnd[], StateError>;

interface LiveTail {
  readonly at: TailAt;
  readonly held: Held;
  readonly endedAt: number;
  readonly body: (ends: readonly WorktreeEnd[]) => (usage: Usage) => string;
  readonly late: LateEnds | undefined;
  readonly record: TailRecord;
}

interface Told {
  readonly ends: readonly WorktreeEnd[];
  readonly usage: Usage;
}

interface CloseFacts {
  readonly check: string;
  readonly ends: readonly WorktreeEnd[];
  readonly late?: LateEnds | undefined;
}

export function tailKey(runID: string): string {
  return `tail:${runID}`;
}

export function provisionalUsage(price: string, made: boolean): Usage {
  return made ? noSessionUsage(price) : gapUsage('no-telemetry', price);
}

export function tailText(record: TailRecord): string {
  return `${JSON.stringify(record, null, 2)}\n`;
}

export function detaches(c: CloseInput, held: Held): boolean {
  return (
    c.d.detachTail === true &&
    c.r.stopping === 'none' &&
    !c.d.stopping() &&
    c.ending.outcome !== 'paused' &&
    !c.ending.noWrite &&
    held.run.finish.released &&
    !held.run.finish.tracePosted
  );
}

export function stepped<A, E>(
  d: Pick<PostDeps, 'clock' | 'log'>,
  at: TailAt,
  step: string,
  work: Op<A, E>,
): Op<Stepped<A>> {
  return op('finish-tail-step')(async (ctx) => {
    const startedAt = d.clock.now();
    const done = await ctx.use(settle(work));
    const ms = d.clock.now() - startedAt;
    if (done.kind === 'ok') return { kind: 'ok', value: done.value, ms };
    if (done.kind === 'aborted') return { kind: 'aborted', ms };
    d.log.event({
      slot: at.slot,
      runId: at.runId,
      event: 'tail-step-failed',
      detail: { runId: at.runId, step, why: messageOf(done).slice(0, WHY_MAX) },
    });
    return { kind: 'failed', ms };
  });
}

export function closeTail(d: PostDeps, end: TailEnd): Op<void> {
  return op('finish-tail-close')(async (ctx) => {
    const { at } = end;
    const renamed = await ctx.use(
      stepped(d, at, 'rename', d.files.rename(at.runDir, TAIL_FILE, TAIL_DONE_FILE)),
    );
    if (renamed.kind === 'aborted') return;
    const unmarked = d.unmarkedEnds.has(at.runId);
    if (renamed.kind === 'ok') d.unmarkedEnds.delete(at.runId);
    if (end.ended !== true && !unmarked) logEnded(d.log, end.facts, end.usage);
    d.log.event({
      slot: at.slot,
      runId: at.runId,
      event: 'tail-ended',
      detail: {
        runId: at.runId,
        posted: end.posted,
        recovered: end.recovered,
        ...end.steps,
        totalMs: d.clock.now() - end.startedAt,
      },
    });
  });
}

interface LateStep {
  readonly ends: readonly WorktreeEnd[];
  readonly steps: Readonly<Record<string, number>>;
}

function lateEndsOf(d: PostDeps, t: LiveTail): Op<LateStep | undefined> {
  return op('finish-tail-scratches')(async (ctx) => {
    if (t.late === undefined) return { ends: [], steps: {} };
    const done = await ctx.use(stepped(d, t.at, 'scratches', t.late));
    if (done.kind === 'aborted') return undefined;
    return { ends: done.kind === 'ok' ? done.value : [], steps: { scratchesMs: done.ms } };
  });
}

function logUnwritten(d: PostDeps, at: TailAt, why: string, kept?: string): void {
  d.log.event({
    slot: at.slot,
    runId: at.runId,
    event: 'tail-unwritten',
    detail: { runId: at.runId, why, ...(kept === undefined ? {} : { kept }) },
  });
}

function keptOwed(d: PostDeps, t: LiveTail, told: Told): Op<boolean> {
  return op('finish-tail-owed')(async (ctx) => {
    const owed = { ...t, record: { ...t.record, ended: true } };
    const written = await ctx.use(settle(writeTail(d, owed, told)));
    if (written.kind === 'ok') return true;
    logUnwritten(d, t.at, messageOf(written).slice(0, WHY_MAX), TRACE_UNPOSTED_FILE);
    return false;
  });
}

function endOwed(d: PostDeps, t: LiveTail, told: Told): Op<void> {
  return op('finish-tail-end-owed')(async (ctx) => {
    if (!(await ctx.use(keptOwed(d, t, told)))) d.unmarkedEnds.add(t.at.runId);
    logEnded(d.log, t.record.facts, told.usage);
  });
}

function liveTail(d: PostDeps, t: LiveTail): Op<void, StateError> {
  return op<{ errors: StateError }>('finish-tail')(async (ctx) => {
    const startedAt = d.clock.now();
    const { at, record } = t;
    const pending = await ctx.use(stepped(d, at, 'check', d.files.exists(at.runDir, TAIL_FILE)));
    if (pending.kind !== 'ok' || !pending.value) return;
    const late = await ctx.use(lateEndsOf(d, t));
    if (late === undefined) return;
    const usageOp = usageOfEnding(d, t.held, { made: record.made, endedAt: t.endedAt });
    const read = await ctx.use(stepped(d, at, 'usage', usageOp));
    if (read.kind === 'aborted') return;
    const usage = read.kind === 'ok' ? read.value : provisionalUsage(d.pricesChecked, record.made);
    const input = {
      slot: at.slot,
      held: t.held,
      made: record.made,
      noWrite: record.noWrite,
      endedAt: t.endedAt,
      body: t.body(late.ends),
      usage,
    };
    const posted = await ctx.use(stepped(d, at, 'post', postBody(d, input)));
    if (posted.kind !== 'ok') return;
    const outcome = posted.value;
    if (outcome === 'owed') {
      await ctx.use(endOwed(d, t, { ends: late.ends, usage }));
      return;
    }
    if (outcome !== 'kept') tracePostedEvent(d, at.slot, at.runId);
    const steps = {
      ...late.steps,
      usageMs: read.ms,
      postMs: posted.ms,
    };
    const facts = record.facts;
    await ctx.use(
      closeTail(d, { at, facts, usage, startedAt, steps, posted: outcome, recovered: false }),
    );
  });
}

function writeTail(d: PostDeps, t: LiveTail, told: Told): Op<void, StateError> {
  return op<{ errors: StateError }>('finish-tail-write')(async (ctx) => {
    const text = t.body(told.ends)(told.usage);
    await ctx.use(d.files.write(t.at.runDir, TRACE_PENDING_FILE, text));
    await ctx.use(d.files.write(t.at.runDir, TAIL_FILE, tailText(t.record)));
  });
}

function tailOf(c: CloseInput, held: Held, input: CloseFacts, endedAt: number): LiveTail {
  const at = { slot: c.slot, runId: held.run.runId, runDir: held.run.runDir };
  const record: TailRecord = {
    v: TAIL_VERSION,
    made: c.ending.made,
    noWrite: c.ending.noWrite,
    facts: endedFactsOf(c, held, endedAt),
  };
  const { check, ends, late } = input;
  const body = (more: readonly WorktreeEnd[]) =>
    traceTextOf(c, held, { check, ends: [...ends, ...more], endedAt });
  return { at, held, endedAt, body, late, record };
}

function detach(c: CloseInput, held: Held, input: CloseFacts): Op<boolean> {
  return op('finish-tail-detach')(async (ctx) => {
    const { d } = c;
    const tail = tailOf(c, held, input, d.clock.now());
    const { at } = tail;
    const usage = provisionalUsage(d.pricesChecked, tail.record.made);
    const written = await ctx.use(settle(writeTail(d, tail, { ends: [], usage })));
    if (written.kind !== 'ok') {
      logUnwritten(d, at, messageOf(written).slice(0, WHY_MAX));
      return false;
    }
    d.later(tailKey(at.runId), liveTail(d, tail));
    d.log.event({
      slot: at.slot,
      runId: at.runId,
      event: 'tail-started',
      detail: { runId: at.runId, issue: held.run.issue },
    });
    return true;
  });
}

export function traceStep(
  c: CloseInput,
  held: Held,
  input: CloseFacts,
): Op<Usage | undefined, StateError> {
  return op<{ errors: StateError }>('finish-trace-step')(async (ctx) => {
    if (detaches(c, held) && (await ctx.use(detach(c, held, input)))) return undefined;
    const { late } = input;
    const more = late === undefined ? [] : await ctx.use(late);
    const facts = { check: input.check, ends: [...input.ends, ...more] };
    const posted = await ctx.use(postTrace(c, held, facts));
    if (posted.owedSince !== undefined) {
      const tail = tailOf(c, held, facts, posted.owedSince);
      await ctx.use(keptOwed(c.d, tail, { ends: [], usage: posted.usage }));
    }
    return posted.usage;
  });
}
