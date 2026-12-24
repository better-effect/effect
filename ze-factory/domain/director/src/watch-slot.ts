import path from 'node:path';
import { op, settle } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { parseJson } from '@better-effect/tools-io';
import { isRecord, isString } from '@better-effect/kernel/guards';
import { CORE_LABELS, RUN_FILES } from '@better-effect/zf-model';
import {
  TRANSCRIPT_CAP,
  TRANSCRIPT_TAIL,
  linesOfText,
  newLinesOf,
} from '@better-effect/zf-sessions';
import type { CoreError, StateError, Limits } from '@better-effect/zf-model';
import type { GitPort, Log, SafeRead, TelemetryCell } from '@better-effect/zf-ports';
import { RESULT_FILE_MAX } from '@better-effect/zf-work-order';
import type { SessionHost } from '@better-effect/zf-session-host-contract';
import type { RunFiles } from '@better-effect/zf-state';
import { observe } from './watch.ts';
import type {
  AgentView,
  Observed,
  ResultState,
  RunView,
  StuckReason,
  WatchDecision,
  WatchInput,
  WatchMemory,
} from './watch.ts';

export const STOP_WAIT_MS = 10_000;
export const STOP_KEYS: readonly (readonly string[])[] = Object.freeze([
  Object.freeze(['esc']),
  Object.freeze(['esc']),
  Object.freeze(['ctrl+c']),
]);
export const TAIL_LINES = 40;
const MINUTE_MS = 60_000;
const DIRECTOR_OWN_FILES: readonly string[] = Object.freeze([
  RUN_FILES.transcript,
  RUN_FILES.startScreen,
]);

export interface WatchContext {
  readonly core: Pick<SessionHost, 'agent' | 'read' | 'keys' | 'label'>;
  readonly git: Pick<GitPort, 'head'>;
  readonly files: Pick<
    RunFiles,
    'readText' | 'readSafe' | 'newestChange' | 'appendText' | 'modifiedAt'
  >;
  readonly limits: Limits;
  readonly vendor: string;
  readonly log: Log;
  readonly mono?: () => number;
}
export interface SlotView {
  readonly agentName: string;
  readonly run: RunView;
  readonly worktree: string | undefined;
  readonly runDir: string;
  readonly telemetry: TelemetryCell;
}
export type WatchOutcome =
  | { readonly kind: 'keep'; readonly memory: WatchMemory; readonly lastActivityAt: number }
  | { readonly kind: 'nudge'; readonly count: number; readonly memory: WatchMemory }
  | { readonly kind: 'blocked'; readonly memory: WatchMemory }
  | { readonly kind: 'turn-ended'; readonly memory: WatchMemory }
  | {
      readonly kind: 'end';
      readonly cause: 'session-lost' | 'no-result' | 'run-folder-unreadable' | StuckReason;
      readonly stopped: boolean;
    };

export function resultStateOf(text: string | undefined, runID: string): ResultState {
  if (text === undefined) return 'none';
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return 'unreadable';
  const found = parsed.value['runId'];
  if (!isString(found)) return 'unreadable';
  return found === runID ? 'this-run' : 'other-run';
}

function stampOf(context: WatchContext, file: string, read: SafeRead): Op<string, StateError> {
  return op<{ errors: StateError }>('watch-result-stamp')(async (ctx) => {
    const at = await ctx.use(context.files.modifiedAt(file));
    const size = read.kind === 'text' ? String(read.size) : read.kind;
    return `${size}:${String(at)}`;
  });
}

function textOf(read: SafeRead): string | undefined {
  return read.kind === 'text' ? read.text : undefined;
}

function agentViewOf(context: WatchContext, name: string): Op<AgentView> {
  return op('watch-agent-view')(async (ctx) => {
    const read = await ctx.use(settle(context.core.agent(name)));
    if (read.kind !== 'ok') return { kind: 'no-answer' };
    return read.value === undefined
      ? { kind: 'gone' }
      : { kind: 'agent', status: read.value.status };
  });
}

function screenOf(context: WatchContext, name: string): Op<string | undefined> {
  return op('watch-screen')(async (ctx) => {
    const read = await ctx.use(settle(context.core.read(name)));
    return read.kind === 'ok' ? read.value : undefined;
  });
}

function headOf(context: WatchContext, worktree: string | undefined): Op<string | undefined> {
  return op('watch-head')(async (ctx) => {
    if (worktree === undefined) return undefined;
    const read = await ctx.use(settle(context.git.head(worktree)));
    return read.kind === 'ok' ? read.value : undefined;
  });
}

export function readWatchFacts(
  context: WatchContext,
  slot: SlotView,
  now: number,
): Op<WatchInput, StateError> {
  return op<{ errors: StateError }>('read-watch-facts')(async (ctx) => {
    const agent = await ctx.use(agentViewOf(context, slot.agentName));
    const screen = await ctx.use(screenOf(context, slot.agentName));
    const file = path.join(slot.runDir, RUN_FILES.result);
    const read = await ctx.use(context.files.readSafe(file, RESULT_FILE_MAX));
    const result =
      read.kind === 'refused' ? 'unreadable' : resultStateOf(textOf(read), slot.run.runId);
    const stamp = result === 'unreadable' ? await ctx.use(stampOf(context, file, read)) : undefined;
    const head = await ctx.use(headOf(context, slot.worktree));
    const changed = await ctx.use(context.files.newestChange(slot.runDir, DIRECTOR_OWN_FILES));
    return {
      now,
      agent,
      screen,
      result,
      ...(stamp === undefined ? {} : { resultStamp: stamp }),
      telemetry: slot.telemetry,
      head,
      runFolderChangedAt: changed,
      ...(context.mono === undefined ? {} : { mono: context.mono() }),
    };
  });
}

function say(
  context: WatchContext,
  slot: SlotView,
  event: string,
  detail: Readonly<Record<string, string | number>>,
): void {
  context.log.event({ slot: slot.agentName, runId: slot.run.runId, event, detail });
}

function tailOf(context: WatchContext, name: string): Op<Result<string, CoreError>> {
  return op('watch-tail')(async (ctx) => {
    const history = await ctx.use(settle(context.core.read(name, TAIL_LINES)));
    return history.kind === 'ok' ? history : ctx.use(settle(context.core.read(name)));
  });
}

export function stopStuck(
  context: WatchContext,
  slot: SlotView,
  cause: StuckReason,
  now: number,
): Op<boolean> {
  return op('stop-stuck')(async (ctx) => {
    let stopped = false;
    for (const keys of STOP_KEYS) {
      await ctx.use(settle(context.core.keys(slot.agentName, keys)));
      await ctx.sleep(STOP_WAIT_MS);
      const view = await ctx.use(agentViewOf(context, slot.agentName));
      if (view.kind === 'gone' || (view.kind === 'agent' && view.status !== 'working')) {
        stopped = true;
        break;
      }
    }
    const tail = await ctx.use(tailOf(context, slot.agentName));
    say(context, slot, 'stuck-stopped', {
      cause,
      ageMinutes: Math.floor((now - slot.run.startedAt) / MINUTE_MS),
      run: slot.run.runId,
      tail: tail.kind === 'ok' ? tail.value : '',
    });
    return stopped;
  });
}

function waitOutcome(
  context: WatchContext,
  slot: SlotView,
  decision: Extract<WatchDecision, { readonly kind: 'provider-wait' | 'skip' }>,
  memory: WatchMemory,
): WatchOutcome {
  if (decision.kind === 'provider-wait' && decision.first) {
    say(context, slot, 'provider-wait', {
      vendor: context.vendor,
      verdict: decision.verdict,
      run: slot.run.runId,
    });
  }
  const last = decision.kind === 'skip' ? slot.run.lastActivityAt : undefined;
  return { kind: 'keep', memory, lastActivityAt: last ?? memory.screenChangedAt };
}

function outcomeOf(
  context: WatchContext,
  slot: SlotView,
  seen: Observed,
  now: number,
): Op<WatchOutcome> {
  const { decision, memory } = seen;
  return op('watch-outcome')(async (ctx): Promise<WatchOutcome> => {
    switch (decision.kind) {
      case 'skip':
      case 'provider-wait':
        return waitOutcome(context, slot, decision, memory);
      case 'working':
        await ctx.use(
          settle(context.core.label(slot.agentName, { [CORE_LABELS.summary]: decision.summary })),
        );
        return { kind: 'keep', memory, lastActivityAt: memory.screenChangedAt };
      case 'stuck': {
        const stopped = await ctx.use(stopStuck(context, slot, decision.cause, now));
        return { kind: 'end', cause: decision.cause, stopped };
      }
      case 'session-lost':
      case 'no-result':
        say(context, slot, decision.kind, { run: slot.run.runId });
        return { kind: 'end', cause: decision.kind, stopped: false };
      case 'nudge':
        return { kind: 'nudge', count: decision.count, memory };
      case 'blocked':
        return { kind: 'blocked', memory };
      case 'turn-ended':
        return { kind: 'turn-ended', memory };
      default:
        return decision satisfies never;
    }
  });
}

interface Previous {
  readonly lines: readonly string[];
  readonly count: number;
}

function previousScreenOf(
  context: WatchContext,
  slot: SlotView,
  memory: WatchMemory,
): Op<Previous> {
  return op('watch-transcript-previous')(async (ctx) => {
    if (memory.screen !== undefined && memory.transcriptLines !== undefined) {
      return { lines: linesOfText(memory.screen), count: memory.transcriptLines };
    }
    const file = path.join(slot.runDir, RUN_FILES.transcript);
    const read = await ctx.use(settle(context.files.readText(file)));
    const saved = read.kind === 'ok' && read.value !== undefined ? linesOfText(read.value) : [];
    const lines =
      memory.screen === undefined ? saved.slice(-TRANSCRIPT_TAIL) : linesOfText(memory.screen);
    return { lines, count: saved.length };
  });
}

export function collectTranscript(
  context: WatchContext,
  slot: SlotView,
  memory: WatchMemory,
  screen: string | undefined,
): Op<number> {
  return op('watch-transcript')(async (ctx) => {
    const previous = await ctx.use(previousScreenOf(context, slot, memory));
    if (screen === undefined) return previous.count;
    const fresh = newLinesOf(previous.lines, linesOfText(screen)).slice(
      0,
      Math.max(0, TRANSCRIPT_CAP - previous.count),
    );
    if (fresh.length === 0) return previous.count;
    const file = path.join(slot.runDir, RUN_FILES.transcript);
    const wrote = await ctx.use(settle(context.files.appendText(file, `${fresh.join('\n')}\n`)));
    return wrote.kind === 'ok' ? previous.count + fresh.length : previous.count;
  });
}

export function watchSlot(
  context: WatchContext,
  slot: SlotView,
  memory: WatchMemory,
  now: number,
): Op<WatchOutcome> {
  return op('watch-slot')(async (ctx): Promise<WatchOutcome> => {
    const read = await ctx.use(settle(readWatchFacts(context, slot, now)));
    if (read.kind !== 'ok') {
      say(context, slot, 'run-folder-unreadable', { run: slot.run.runId });
      return { kind: 'end', cause: 'run-folder-unreadable', stopped: false };
    }
    const lines = await ctx.use(collectTranscript(context, slot, memory, read.value.screen));
    const seen = observe(slot.run, read.value, context.limits, memory);
    if (seen.clockJump !== undefined) {
      say(context, slot, 'watch-clock-jump', { shiftMs: seen.clockJump, run: slot.run.runId });
    }
    const counted: Observed = {
      ...seen,
      memory: { ...seen.memory, transcriptLines: lines },
    };
    return ctx.use(outcomeOf(context, slot, counted, now));
  });
}
