import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isNumber, isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { attempt, isUnsent, postedSince, TrackerError } from '@better-effect/zf-model';
import type { RunRecord } from '@better-effect/zf-model';
import { freshComments } from '@better-effect/zf-ports';
import { ownershipGate, readOwner } from './effect-own.ts';
import type { EffectDeps, EffectEnd } from './effect-types.ts';

export const OWED_NOTICE_FILE = 'owed-notice.json';
const OWED_MAX_BYTES = 65_536;
const HEADS: readonly string[] = Object.freeze(['QUESTION:', 'NEEDS-HUMAN ']);

export interface Notice {
  readonly issue: number;
  readonly runId: string;
  readonly at: number;
  readonly index: number;
  readonly cause: string;
  readonly retry?: string | undefined;
  readonly detail?: string | undefined;
  readonly text: string;
  readonly commented?: boolean | undefined;
  readonly commentId?: number | undefined;
  readonly labelled?: boolean | undefined;
}

export type StoredNotice =
  | { readonly kind: 'none' | 'unreadable' | 'foreign' }
  | { readonly kind: 'notice'; readonly notice: Notice };

type Sender = Pick<EffectDeps, 'tracker' | 'files' | 'budgets' | 'wait' | 'clock'>;
export type Refused = Pick<Notice, 'index' | 'cause' | 'retry' | 'detail' | 'text'>;
type Owner = Pick<RunRecord, 'issue' | 'runId'>;

interface Stepped {
  readonly patch?: Partial<Notice>;
  readonly held?: TrackerError | undefined;
}

function heldOf(error: unknown): TrackerError | undefined {
  return error instanceof TrackerError && isUnsent(error) && error.class === 'rate-limited'
    ? error
    : undefined;
}

function post(d: Sender, notice: Notice): Op<Stepped> {
  return op('notice-post')(async (ctx) => {
    const said = await ctx.use(attempt(d.tracker.postComment(notice.issue, notice.text)));
    if (said.kind === 'ok') return { patch: { commented: true, commentId: said.value.id } };
    const held = heldOf(said.error);
    return held === undefined ? { patch: { commented: true } } : { held };
  });
}

function commentStep(d: Sender, notice: Notice, again: boolean): Op<Stepped> {
  return op('notice-comment')(async (ctx) => {
    if (!again) return ctx.use(post(d, notice));
    const read = await ctx.use(attempt(freshComments(d.tracker, notice.issue)));
    if (read.kind === 'failed') return { held: heldOf(read.error) };
    const found = postedSince(read.value, notice.text, notice.at);
    if (found !== undefined) return { patch: { commented: true, commentId: found.id } };
    return ctx.use(post(d, notice));
  });
}

function labelStep(d: Sender, notice: Notice): Op<Stepped> {
  return op('notice-label')(async (ctx) => {
    const done = await ctx.use(attempt(d.tracker.addLabel(notice.issue, 'wait:owner')));
    const held = done.kind === 'failed' ? heldOf(done.error) : undefined;
    return held === undefined ? { patch: { labelled: true } } : { held };
  });
}

function record(d: Sender, runDir: string, notice: Notice): Op<boolean> {
  return op('effect-notice-record')(async (ctx) => {
    const text = JSON.stringify(notice);
    const wrote = await ctx.use(attempt(d.files.write(runDir, OWED_NOTICE_FILE, text)));
    return wrote.kind === 'ok';
  });
}

function sendSteps(
  d: Sender,
  runDir: string,
  notice: Notice,
  again: boolean,
): Op<TrackerError | undefined> {
  return op('effect-notice-send')(async (ctx) => {
    let now = notice;
    let durable = true;
    if (now.commented !== true) {
      const said = await ctx.use(commentStep(d, now, again));
      if (said.patch === undefined) return said.held;
      now = { ...now, ...said.patch };
      durable = await ctx.use(record(d, runDir, now));
    }
    if (now.labelled === true) return undefined;
    const done = await ctx.use(labelStep(d, now));
    if (done.patch === undefined) return durable ? done.held : undefined;
    await ctx.use(record(d, runDir, { ...now, ...done.patch }));
    return undefined;
  });
}

export function isSettled(notice: Notice): boolean {
  return notice.commented === true && notice.labelled === true;
}

function blockedEnd(notice: Notice, held?: TrackerError): EffectEnd {
  const { index, cause, retry, detail } = notice;
  return {
    kind: 'blocked',
    index,
    cause,
    retry,
    stop: undefined,
    ...(detail === undefined ? {} : { detail }),
    ...(held === undefined ? {} : { held }),
  };
}

export function tellOwner(d: Sender, run: RunRecord, refused: Refused): Op<EffectEnd> {
  return op('effect-tell-owner')(async (ctx) => {
    const at = d.clock.now();
    const notice: Notice = { ...refused, issue: run.issue, runId: run.runId, at };
    const stored = await ctx.use(record(d, run.runDir, notice));
    const held = await ctx.use(sendSteps(d, run.runDir, notice, false));
    return blockedEnd(notice, stored ? held : undefined);
  });
}

function isOptional(value: unknown, guard: (value: unknown) => boolean): boolean {
  return value === undefined || guard(value);
}

function isFlag(value: unknown): boolean {
  return typeof value === 'boolean';
}

const SHAPE: Readonly<Record<string, (value: unknown) => boolean>> = Object.freeze({
  issue: isNumber,
  runId: isString,
  at: isNumber,
  index: isNumber,
  cause: isString,
  text: isString,
  retry: (value: unknown) => isOptional(value, isString),
  detail: (value: unknown) => isOptional(value, isString),
  commented: (value: unknown) => isOptional(value, isFlag),
  commentId: (value: unknown) => isOptional(value, isNumber),
  labelled: (value: unknown) => isOptional(value, isFlag),
});

function isNotice(value: unknown): value is Notice {
  return isRecord(value) && Object.entries(SHAPE).every(([key, holds]) => holds(value[key]));
}

function judged(text: string, owner: Owner): StoredNotice {
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok' || !isNotice(parsed.value)) return { kind: 'unreadable' };
  const notice = parsed.value;
  if (notice.runId !== owner.runId || notice.issue !== owner.issue) return { kind: 'foreign' };
  const headed = HEADS.some((head) => notice.text.startsWith(head));
  if (!headed || !notice.text.includes(owner.runId)) return { kind: 'unreadable' };
  return { kind: 'notice', notice: { ...notice, issue: owner.issue } };
}

export function owedNoticeOf(d: Sender, runDir: string, owner: Owner): Op<StoredNotice> {
  return op('effect-owed-notice')(async (ctx) => {
    const read = await ctx.use(attempt(d.files.readSafe(runDir, OWED_NOTICE_FILE, OWED_MAX_BYTES)));
    if (read.kind === 'failed') return { kind: 'unreadable' };
    if (read.value.kind === 'missing') return { kind: 'none' };
    return read.value.kind === 'text' ? judged(read.value.text, owner) : { kind: 'unreadable' };
  });
}

export function resumeNotice(d: EffectDeps, run: RunRecord, notice: Notice): Op<EffectEnd> {
  return op('effect-resume-notice')(async (ctx) => {
    if (isSettled(notice)) return blockedEnd(notice);
    const gate = await ctx.use(ownershipGate(d, run));
    if (gate.kind === 'lost') {
      return { kind: 'ownership-lost', index: notice.index, holderState: gate.holderState };
    }
    if (gate.kind !== 'verified') return blockedEnd(notice);
    return blockedEnd(notice, await ctx.use(sendSteps(d, run.runDir, notice, true)));
  });
}

export function sendStoredNotice(d: Sender, runDir: string, owner: Owner): Op<void> {
  return op('effect-stored-notice')(async (ctx) => {
    const stored = await ctx.use(owedNoticeOf(d, runDir, owner));
    if (stored.kind !== 'notice' || isSettled(stored.notice)) return;
    const read = await ctx.use(attempt(readOwner(d.tracker, owner)));
    if (read.kind === 'failed') return;
    if (read.value.kind === 'lost') {
      await ctx.use(record(d, runDir, { ...stored.notice, commented: true, labelled: true }));
      return;
    }
    await ctx.use(sendSteps(d, runDir, stored.notice, true));
  });
}
