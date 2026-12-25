import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { attempt, isUnsent, postOnce, TrackerError } from '@better-effect/zf-model';
import type { RunRecord } from '@better-effect/zf-model';
import { ownershipGate, readOwner, unknownCauseOf } from './effect-own.ts';
import type { EffectDeps, EffectEnd } from './effect-types.ts';

export const OWED_NOTICE_FILE = 'owed-notice.json';
const OWED_MAX_BYTES = 65_536;

export interface Notice {
  readonly issue: number;
  readonly runId: string;
  readonly sent?: boolean;
  readonly index: number;
  readonly cause: string;
  readonly retry?: string | undefined;
  readonly detail?: string | undefined;
  readonly text: string;
}

function heldOf(error: unknown): TrackerError | undefined {
  return error instanceof TrackerError && isUnsent(error) && error.class === 'rate-limited'
    ? error
    : undefined;
}

type Sender = Pick<EffectDeps, 'tracker' | 'files' | 'budgets' | 'wait'>;
export type Refused = Omit<Notice, 'issue' | 'runId' | 'sent'>;

function sent(d: Sender, issue: number, text: string): Op<TrackerError | undefined> {
  return op('notify-owner')(async (ctx) => {
    const { tracker } = d;
    const said = await ctx.use(
      attempt(postOnce(tracker.comments(issue), tracker.postComment(issue, text), text)),
    );
    const held = said.kind === 'failed' ? heldOf(said.error) : undefined;
    if (held !== undefined) return held;
    const labelled = await ctx.use(attempt(tracker.addLabel(issue, 'wait:owner')));
    return labelled.kind === 'failed' ? heldOf(labelled.error) : undefined;
  });
}

function record(d: Sender, runDir: string, notice: Notice): Op<void> {
  return op('effect-notice-record')(async (ctx) => {
    await ctx.use(attempt(d.files.write(runDir, OWED_NOTICE_FILE, JSON.stringify(notice))));
  });
}

function recordedSend(d: Sender, runDir: string, notice: Notice): Op<TrackerError | undefined> {
  return op('effect-notice-send')(async (ctx) => {
    await ctx.use(record(d, runDir, notice));
    const held = await ctx.use(sent(d, notice.issue, notice.text));
    if (held === undefined) await ctx.use(record(d, runDir, { ...notice, sent: true }));
    return held;
  });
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
    const notice = { ...refused, issue: run.issue, runId: run.runId };
    return blockedEnd(notice, await ctx.use(recordedSend(d, run.runDir, notice)));
  });
}

function textOf(value: unknown): string | undefined {
  return isString(value) ? value : undefined;
}

function noticeOf(text: string): Notice | undefined {
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { issue, runId, index, cause, retry, detail, text: body } = parsed.value;
  if (typeof issue !== 'number' || typeof index !== 'number') return undefined;
  if (!isString(runId) || !isString(cause) || !isString(body)) return undefined;
  const found = { issue, runId, index, cause, text: body, sent: parsed.value['sent'] === true };
  return { ...found, retry: textOf(retry), detail: textOf(detail) };
}

export function owedNoticeOf(d: Sender, runDir: string): Op<Notice | undefined> {
  return op('effect-owed-notice')(async (ctx) => {
    const read = await ctx.use(attempt(d.files.readSafe(runDir, OWED_NOTICE_FILE, OWED_MAX_BYTES)));
    return read.kind === 'ok' && read.value.kind === 'text' ? noticeOf(read.value.text) : undefined;
  });
}

export function resumeNotice(d: EffectDeps, run: RunRecord, notice: Notice): Op<EffectEnd> {
  return op('effect-resume-notice')(async (ctx) => {
    if (notice.sent === true) return blockedEnd(notice);
    const gate = await ctx.use(ownershipGate(d, run));
    const { index } = notice;
    if (gate.kind === 'lost') {
      return { kind: 'ownership-lost', index, holderState: gate.holderState };
    }
    if (gate.kind === 'unknown-used-up') {
      const cause = unknownCauseOf(gate, gate.cls);
      return { kind: 'failed-no-write', index, cause, retry: undefined, stop: undefined };
    }
    return blockedEnd(notice, await ctx.use(recordedSend(d, run.runDir, notice)));
  });
}

export function sendStoredNotice(d: Sender, runDir: string): Op<void> {
  return op('effect-stored-notice')(async (ctx) => {
    const notice = await ctx.use(owedNoticeOf(d, runDir));
    if (notice === undefined || notice.sent === true) return;
    const owner = await ctx.use(attempt(readOwner(d.tracker, notice)));
    if (owner.kind === 'failed') return;
    if (owner.value.kind === 'lost') {
      await ctx.use(record(d, runDir, { ...notice, sent: true }));
      return;
    }
    await ctx.use(recordedSend(d, runDir, notice));
  });
}
