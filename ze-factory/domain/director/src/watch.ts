import type { TelemetryRow, AgentStatus, Limits, RunRecord } from '@better-effect/zf-model';
import { AGENT_ERROR, MAX_NUDGES, TICK_MS, startedAtOf } from '@better-effect/zf-model';

export const IDLE_GRACE_MS = 60_000;
export const MISSED_TICKS_LIMIT = 5;
export const PROVIDER_VERDICTS: readonly string[] = Object.freeze([
  'provider-errors',
  'provider-stopped',
  'usage-limit',
]);
const MINUTE_MS = 60_000;

export const STUCK_REASONS = Object.freeze([
  'hung-model',
  'hung-tool',
  'died',
  'silent-run',
  'active-run',
  'unknown-state',
  'provider-wait',
  AGENT_ERROR,
] as const);
export type StuckReason = (typeof STUCK_REASONS)[number];
export type AgentView =
  | { readonly kind: 'agent'; readonly status: AgentStatus }
  | { readonly kind: 'gone' }
  | { readonly kind: 'no-answer' };
export type ResultState = 'this-run' | 'other-run' | 'none' | 'unreadable';
export interface WatchInput {
  readonly now: number;
  readonly agent: AgentView;
  readonly screen: string | undefined;
  readonly result: ResultState;
  readonly telemetry: TelemetryRow | 'no-data';
  readonly head: string | undefined;
  readonly runFolderChangedAt: number | undefined;
  readonly mono?: number;
  readonly finishWaits?: boolean;
}
export interface RunView {
  readonly runId: string;
  readonly issue: number;
  readonly state: string;
  readonly startedAt: number;
  readonly promptSentAt: number;
  readonly nudges: number;
  readonly lastActivityAt: number | undefined;
  readonly erroredAt?: number | undefined;
}
export interface WatchMemory {
  readonly screen: string | undefined;
  readonly screenChangedAt: number;
  readonly status: AgentStatus | undefined;
  readonly statusSince: number;
  readonly head: string | undefined;
  readonly progressAt: number;
  readonly nudgedAt: number | undefined;
  readonly providerSaid: string | undefined;
  readonly providerSince: number | undefined;
  readonly tickAt: number | undefined;
  readonly monoAt?: number | undefined;
  readonly missedTicks: number;
  readonly transcriptLines: number | undefined;
}
export type WatchDecision =
  | { readonly kind: 'skip' }
  | { readonly kind: 'session-lost' }
  | { readonly kind: 'blocked' }
  | { readonly kind: 'turn-ended' }
  | { readonly kind: 'nudge'; readonly count: number }
  | { readonly kind: 'no-result' }
  | { readonly kind: 'provider-wait'; readonly verdict: string; readonly first: boolean }
  | { readonly kind: 'stuck'; readonly cause: StuckReason }
  | { readonly kind: 'working'; readonly summary: string };
export interface Observed {
  readonly decision: WatchDecision;
  readonly memory: WatchMemory;
  readonly clockJump?: number;
}
export type CoreHealth =
  | { readonly kind: 'ok' }
  | { readonly kind: 'silent'; readonly first: boolean }
  | { readonly kind: 'core-down' };

function timeOf(text: string | null): number | undefined {
  if (text === null) return undefined;
  const time = Date.parse(text);
  return Number.isFinite(time) ? time : undefined;
}

export function runViewOf(run: RunRecord): RunView {
  const startedAt = startedAtOf(run.runId) ?? timeOf(run.phaseAt) ?? 0;
  return {
    runId: run.runId,
    issue: run.issue,
    state: run.state,
    startedAt,
    promptSentAt: timeOf(run.promptSentAt) ?? startedAt,
    nudges: run.nudges,
    lastActivityAt: timeOf(run.lastActivityAt),
    erroredAt: timeOf(run.lastWorkingAt),
  };
}

export function memoryOf(run: RunView, now: number): WatchMemory {
  return {
    screen: undefined,
    screenChangedAt: run.lastActivityAt ?? run.promptSentAt,
    status: undefined,
    statusSince: now,
    head: undefined,
    progressAt: run.startedAt,
    nudgedAt: undefined,
    providerSaid: run.erroredAt === undefined ? undefined : AGENT_ERROR,
    providerSince: run.erroredAt,
    tickAt: undefined,
    missedTicks: 0,
    transcriptLines: undefined,
  };
}

function withScreen(memory: WatchMemory, input: WatchInput): WatchMemory {
  if (input.screen === undefined || input.screen === memory.screen) return memory;
  return {
    ...memory,
    screen: input.screen,
    screenChangedAt: memory.screen === undefined ? memory.screenChangedAt : input.now,
  };
}

function withStatus(memory: WatchMemory, input: WatchInput): WatchMemory {
  if (input.agent.kind !== 'agent' || input.agent.status === memory.status) return memory;
  return { ...memory, status: input.agent.status, statusSince: input.now };
}

function withProgress(memory: WatchMemory, input: WatchInput): WatchMemory {
  const moved = input.head !== undefined && memory.head !== undefined && input.head !== memory.head;
  const head = input.head ?? memory.head;
  const progressAt = moved ? input.now : memory.progressAt;
  const folder = input.runFolderChangedAt;
  return {
    ...memory,
    head,
    progressAt: folder !== undefined && folder > progressAt ? folder : progressAt,
  };
}

export function nextMemory(memory: WatchMemory, input: WatchInput): WatchMemory {
  if (input.agent.kind === 'no-answer') {
    return { ...memory, missedTicks: memory.missedTicks + 1 };
  }
  return withProgress(withStatus(withScreen({ ...memory, missedTicks: 0 }, input), input), input);
}

export function summaryOf(run: RunView, status: string, now: number): string {
  const minutes = Math.max(0, Math.floor((now - run.startedAt) / MINUTE_MS));
  return `#${String(run.issue)} ${run.state} ${status} ${String(minutes)}m`;
}

function wrote(input: WatchInput): boolean {
  return input.result === 'this-run' || input.result === 'unreadable';
}

function stuck(cause: StuckReason, memory: WatchMemory): Observed {
  return { decision: { kind: 'stuck', cause }, memory };
}

function idleObserved(run: RunView, input: WatchInput, memory: WatchMemory): Observed | undefined {
  if (wrote(input)) {
    return { decision: { kind: 'turn-ended' }, memory };
  }
  if (input.finishWaits === true) {
    const summary = summaryOf(run, 'finishing', input.now);
    return {
      decision: { kind: 'working', summary },
      memory: { ...memory, statusSince: input.now },
    };
  }
  const waited = input.now - Math.max(memory.statusSince, run.promptSentAt) >= IDLE_GRACE_MS;
  const gap = memory.nudgedAt === undefined || input.now - memory.nudgedAt >= IDLE_GRACE_MS;
  if (!waited || !gap) return undefined;
  return run.nudges < MAX_NUDGES
    ? {
        decision: { kind: 'nudge', count: run.nudges + 1 },
        memory: { ...memory, nudgedAt: input.now },
      }
    : { decision: { kind: 'no-result' }, memory };
}

function providerObserved(telemetry: TelemetryRow, memory: WatchMemory): Observed | undefined {
  if (!PROVIDER_VERDICTS.includes(telemetry.verdict)) return undefined;
  return {
    decision: {
      kind: 'provider-wait',
      verdict: telemetry.verdict,
      first: memory.providerSaid !== telemetry.verdict,
    },
    memory: { ...memory, providerSaid: telemetry.verdict },
  };
}

function telemetryObserved(telemetry: TelemetryRow, memory: WatchMemory): Observed | undefined {
  const provider = providerObserved(telemetry, memory);
  if (provider !== undefined) return provider;
  switch (telemetry.verdict) {
    case 'hung-model':
      return stuck('hung-model', memory);
    case 'hung-tool':
      return stuck('hung-tool', memory);
    case 'died':
      return stuck('died', memory);
    default:
      return undefined;
  }
}

function workingObserved(
  run: RunView,
  input: WatchInput,
  limits: Limits,
  memory: WatchMemory,
): Observed {
  const { now, telemetry } = input;
  const known = telemetry === 'no-data' ? undefined : telemetryObserved(telemetry, memory);
  if (known !== undefined) return known;
  if (telemetry === 'no-data' && now - memory.screenChangedAt >= limits.silentRun) {
    return stuck('silent-run', memory);
  }
  if (now - run.startedAt >= limits.activeRun && now - memory.progressAt >= limits.activeRun) {
    return stuck('active-run', memory);
  }
  return { decision: { kind: 'working', summary: summaryOf(run, 'working', now) }, memory };
}

function errorObserved(input: WatchInput, memory: WatchMemory): Observed {
  const { telemetry } = input;
  const known = telemetry === 'no-data' ? undefined : providerObserved(telemetry, memory);
  if (known !== undefined) return known;
  if (wrote(input)) {
    return { decision: { kind: 'turn-ended' }, memory };
  }
  return {
    decision: {
      kind: 'provider-wait',
      verdict: AGENT_ERROR,
      first: memory.providerSaid !== AGENT_ERROR,
    },
    memory: { ...memory, providerSaid: AGENT_ERROR },
  };
}

function statusObserved(
  run: RunView,
  input: WatchInput,
  limits: Limits,
  memory: WatchMemory,
  status: AgentStatus,
): Observed {
  switch (status) {
    case 'blocked':
      return { decision: { kind: 'blocked' }, memory };
    case 'idle':
    case 'done':
      return (
        idleObserved(run, input, memory) ?? {
          decision: { kind: 'working', summary: summaryOf(run, status, input.now) },
          memory,
        }
      );
    case 'working':
      return workingObserved(run, input, limits, memory);
    case 'error':
      return errorObserved(input, memory);
    case 'unknown':
      if (wrote(input)) {
        return { decision: { kind: 'turn-ended' }, memory };
      }
      return input.now - memory.statusSince > limits.silence
        ? stuck('unknown-state', memory)
        : {
            decision: { kind: 'working', summary: summaryOf(run, status, input.now) },
            memory,
          };
    default:
      return status satisfies never;
  }
}

export const CLOCK_JUMP_TICKS = 3;
const CLEARS_PROVIDER_WAIT: readonly string[] = Object.freeze([
  'working',
  'nudge',
  'no-result',
  'turn-ended',
]);

function shiftOf(memory: WatchMemory, input: WatchInput): number | undefined {
  const { now } = input;
  if (memory.tickAt === undefined) return undefined;
  if (input.mono !== undefined && memory.monoAt !== undefined) {
    const drift = now - memory.tickAt - (input.mono - memory.monoAt);
    return Math.abs(drift) > CLOCK_JUMP_TICKS * TICK_MS ? drift : undefined;
  }
  if (now < memory.tickAt) return now - memory.tickAt;
  const gap = now - memory.tickAt;
  return gap > CLOCK_JUMP_TICKS * TICK_MS ? gap - TICK_MS : undefined;
}

function shifted(memory: WatchMemory, by: number, measured: boolean): WatchMemory {
  const moved: WatchMemory = {
    ...memory,
    screenChangedAt: memory.screenChangedAt + by,
    progressAt: memory.progressAt + by,
    providerSince: memory.providerSince === undefined ? undefined : memory.providerSince + by,
  };
  if (!measured) return moved;
  return {
    ...moved,
    statusSince: memory.statusSince + by,
    nudgedAt: memory.nudgedAt === undefined ? undefined : memory.nudgedAt + by,
  };
}

function waitStartOf(run: RunView, memory: WatchMemory, verdict: string, now: number): number {
  if (memory.providerSince !== undefined) return memory.providerSince;
  if (verdict !== AGENT_ERROR || memory.tickAt !== undefined) return now;
  return Math.min(now, Math.max(memory.screenChangedAt, memory.progressAt, run.promptSentAt));
}

function withProviderWait(run: RunView, seen: Observed, now: number, limits: Limits): Observed {
  const { decision, memory } = seen;
  if (decision.kind === 'provider-wait') {
    const since = waitStartOf(run, memory, decision.verdict, now);
    const held = { ...memory, providerSince: since };
    return now - since >= limits.providerWait
      ? stuck(decision.verdict === AGENT_ERROR ? AGENT_ERROR : 'provider-wait', held)
      : { decision, memory: held };
  }
  if (!CLEARS_PROVIDER_WAIT.includes(decision.kind)) return seen;
  return { decision, memory: { ...memory, providerSince: undefined } };
}

function observeAt(run: RunView, input: WatchInput, limits: Limits, memory: WatchMemory): Observed {
  const next = nextMemory(memory, input);
  switch (input.agent.kind) {
    case 'no-answer':
      return { decision: { kind: 'skip' }, memory: next };
    case 'gone':
      return { decision: { kind: 'session-lost' }, memory: next };
    case 'agent':
      return statusObserved(run, input, limits, next, input.agent.status);
    default:
      return input.agent satisfies never;
  }
}

export function observe(
  run: RunView,
  input: WatchInput,
  limits: Limits,
  memory: WatchMemory,
): Observed {
  const by = shiftOf(memory, input);
  const measured = input.mono !== undefined && memory.monoAt !== undefined;
  const base = by === undefined ? memory : shifted(memory, by, measured);
  const seen = withProviderWait(run, observeAt(run, input, limits, base), input.now, limits);
  return {
    ...seen,
    memory: { ...seen.memory, tickAt: input.now, monoAt: input.mono },
    ...(by === undefined ? {} : { clockJump: by }),
  };
}

export function stuckCountAfter(count: number, cause: StuckReason | undefined): number {
  return cause === undefined ? 0 : count + 1;
}

export function coreHealthOf(input: {
  readonly missedTicks: number;
  readonly coreRuns: boolean | undefined;
  readonly coreDownSince: number | undefined;
  readonly coreDownMs: number;
  readonly now: number;
}): CoreHealth {
  const { missedTicks, coreRuns, coreDownSince, coreDownMs, now } = input;
  if (coreRuns === false && coreDownSince !== undefined && now - coreDownSince >= coreDownMs) {
    return { kind: 'core-down' };
  }
  if (missedTicks >= MISSED_TICKS_LIMIT) {
    return { kind: 'silent', first: missedTicks === MISSED_TICKS_LIMIT };
  }
  return { kind: 'ok' };
}
