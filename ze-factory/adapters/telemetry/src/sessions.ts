import type {
  Limits,
  ProcessFileRead,
  SessionEvent,
  SessionKey,
  SessionState,
  SessionTelemetry,
  SlowTool,
  Verdict,
} from './model.ts';
import type { ProcessLayout } from '@better-effect/tools-process-docs';
import { NO_QUIRKS } from '@better-effect/zf-harness-contract/otel';
import { usageCost } from '@better-effect/zf-pricing';
import type { PriceTable } from '@better-effect/zf-pricing';
import type { HarnessQuirks, HarnessTelemetry } from '@better-effect/zf-harness-contract/otel';
import { readsOf } from './reads.ts';

export const DEFAULT_LIMITS: Limits = Object.freeze({
  hungTool: 1_200_000,
  hungModel: 600_000,
  providerErrors: 3,
});
export const SLOWEST_TOOLS = 5;
export const DETAIL_LENGTH = 100;
export const BRIEF_LENGTH = 80;
export const WORKER_BRIEF = Object.freeze(/you are worker ([\w/-]+)/iu);
export const JOB_BRIEF: Readonly<RegExp> = Object.freeze(
  /^you are ([a-z][a-z0-9-]{0,19}) \S+, model \S+ job order /iu,
);
export const ROLE_PHRASES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  sweep: Object.freeze(['run a sweep', 'continue the sweep']),
  watch: Object.freeze(['watch the team']),
  polish: Object.freeze(['polish the process']),
  heal: Object.freeze(['heal the process']),
  triage: Object.freeze(['triage the backlog']),
});

interface OpenTool {
  readonly name: string;
  readonly since: number;
  readonly detail: string;
}

interface Fold {
  readonly key: SessionKey;
  readonly quirks: HarnessQuirks;
  slot: string | undefined;
  brief: string | undefined;
  model: string | undefined;
  firstEventAt: number;
  lastEventAt: number;
  waitingSince: number | undefined;
  errorsInRow: number;
  lastErrorStatus: string;
  lastErrorAt: number;
  modelCalls: number;
  toolCalls: number;
  apiErrors: number;
  tokensIn: number;
  tokensCached: number;
  tokensOut: number;
  cost: number;
  readonly unpriced: Map<string, number>;
  modelTime: number;
  toolTime: number;
  firstTokenTotal: number;
  firstTokenCount: number;
  readonly open: Map<string, OpenTool>;
  readonly readIDs: Set<string>;
  reads: ProcessFileRead[];
  slowest: SlowTool[];
}

export function slotOf(brief: string): string | undefined {
  const worker = WORKER_BRIEF.exec(brief)?.[1];
  if (worker !== undefined) return worker;
  const job = JOB_BRIEF.exec(brief)?.[1]?.toLowerCase();
  if (job !== undefined) return job;
  const text = brief.toLowerCase();
  return Object.entries(ROLE_PHRASES).find(([, phrases]) =>
    phrases.some((phrase) => text.includes(phrase)),
  )?.[0];
}

function cut(text: string, length: number): string {
  const line = text.replaceAll(/\s+/gu, ' ').trim();
  return line.length > length ? `${line.slice(0, length)}…` : line;
}

function newFold(event: SessionEvent, quirks: HarnessQuirks): Fold {
  return {
    key: event.key,
    quirks,
    slot: undefined,
    brief: undefined,
    model: undefined,
    firstEventAt: event.time,
    lastEventAt: event.time,
    waitingSince: undefined,
    errorsInRow: 0,
    lastErrorStatus: '',
    lastErrorAt: Number.NEGATIVE_INFINITY,
    modelCalls: 0,
    toolCalls: 0,
    apiErrors: 0,
    tokensIn: 0,
    tokensCached: 0,
    tokensOut: 0,
    cost: 0,
    unpriced: new Map(),
    modelTime: 0,
    toolTime: 0,
    firstTokenTotal: 0,
    firstTokenCount: 0,
    open: new Map(),
    readIDs: new Set(),
    reads: [],
    slowest: [],
  };
}

function addReads(fold: Fold, event: SessionEvent, layout: ProcessLayout | undefined): void {
  if (layout === undefined) return;
  if (event.id !== '' && fold.readIDs.has(event.id)) return;
  const found = readsOf(event.time, event.name, event.text, layout);
  if (found.length === 0) return;
  if (event.id !== '') fold.readIDs.add(event.id);
  fold.reads.push(...found);
}

function addPrompt(fold: Fold, event: SessionEvent): void {
  const slot = slotOf(event.text);
  if (slot !== undefined || fold.brief === undefined) {
    fold.slot = slot ?? fold.slot;
    fold.brief = cut(event.text, BRIEF_LENGTH);
  }
  if (fold.quirks.slotPromptResetsReads && slot !== undefined) {
    fold.reads = [];
    fold.readIDs.clear();
  }
  fold.waitingSince = event.time;
}

function addFirstToken(fold: Fold, value: number): void {
  if (value <= 0) return;
  fold.firstTokenTotal += value;
  fold.firstTokenCount += 1;
}

function priceEvent(fold: Fold, event: SessionEvent, prices: PriceTable | undefined): void {
  const model = event.model === '' ? (fold.model ?? '') : event.model;
  const counts = {
    model,
    tokensIn: event.tokensIn,
    tokensCacheWrite: event.tokensCacheWrite,
    tokensCached: event.tokensCached,
    tokensOut: event.tokensOut,
    requests: event.requests,
  };
  const cost = prices === undefined ? undefined : usageCost(prices, counts);
  if (cost !== undefined) {
    fold.cost += cost;
    return;
  }
  const name = model === '' ? 'unknown-model' : model;
  fold.unpriced.set(
    name,
    (fold.unpriced.get(name) ?? 0) + event.tokensIn + event.tokensCached + event.tokensOut,
  );
}

function addModelEnd(fold: Fold, event: SessionEvent, prices: PriceTable | undefined): void {
  fold.modelCalls += 1;
  fold.errorsInRow = 0;
  fold.tokensIn += event.tokensIn;
  fold.tokensCached += event.tokensCached;
  fold.tokensOut += event.tokensOut;
  priceEvent(fold, event, prices);
  fold.modelTime += event.duration;
  addFirstToken(fold, event.firstToken);
  fold.waitingSince = undefined;
}

function addToolEnd(fold: Fold, event: SessionEvent, layout: ProcessLayout | undefined): void {
  const started = fold.open.get(event.id);
  fold.open.delete(event.id);
  fold.toolCalls += 1;
  fold.toolTime += event.duration;
  const name = event.name === '' ? (started?.name ?? '') : event.name;
  fold.slowest = [
    ...fold.slowest,
    { name, duration: event.duration, detail: cut(event.text, DETAIL_LENGTH) },
  ]
    .toSorted((first, second) => second.duration - first.duration)
    .slice(0, SLOWEST_TOOLS);
  addReads(fold, event, layout);
  if (fold.open.size === 0) fold.waitingSince = event.time;
}

function addEvent(
  fold: Fold,
  event: SessionEvent,
  layout: ProcessLayout | undefined,
  prices: PriceTable | undefined,
): void {
  fold.lastEventAt = Math.max(fold.lastEventAt, event.time);
  fold.firstEventAt = Math.min(fold.firstEventAt, event.time);
  if (event.model !== '') fold.model = event.model;
  switch (event.kind) {
    case 'prompt':
      addPrompt(fold, event);
      break;
    case 'model-end':
      addModelEnd(fold, event, prices);
      break;
    case 'model-error':
      fold.apiErrors += 1;
      fold.errorsInRow += 1;
      fold.lastErrorStatus = event.status;
      fold.lastErrorAt = event.time;
      break;
    case 'first-token':
      addFirstToken(fold, event.firstToken);
      break;
    case 'tool-start':
      fold.open.set(event.id, {
        name: event.name,
        since: event.time,
        detail: cut(event.text, DETAIL_LENGTH),
      });
      fold.waitingSince = undefined;
      addReads(fold, event, layout);
      break;
    case 'tool-end':
      addToolEnd(fold, event, layout);
      break;
    case 'response':
      fold.waitingSince = undefined;
      break;
    case 'other':
      break;
    default:
      event.kind satisfies never;
  }
}

function stateOf(fold: Fold): SessionState {
  const oldest = [...fold.open.values()].toSorted((first, second) => first.since - second.since)[0];
  if (oldest !== undefined) return { kind: 'tool', ...oldest };
  if (fold.waitingSince !== undefined) return { kind: 'model', since: fold.waitingSince };
  return { kind: 'idle', since: fold.lastEventAt };
}

export function verdictOf(
  state: SessionState,
  errorsInRow: number,
  lastErrorStatus: string,
  lastEventAt: number,
  now: number,
  limits: Limits,
  endedOnError = false,
): Verdict {
  if (state.kind === 'tool' && now - state.since > limits.hungTool) {
    return { kind: 'hung-tool', tool: state.name, age: now - state.since };
  }
  if (errorsInRow >= limits.providerErrors) {
    return { kind: 'provider-errors', status: lastErrorStatus, count: errorsInRow };
  }
  if (state.kind === 'model' && now - lastEventAt > limits.hungModel) {
    return endedOnError
      ? { kind: 'provider-stopped', status: lastErrorStatus, age: now - lastEventAt }
      : { kind: 'hung-model', age: now - lastEventAt };
  }
  return { kind: 'ok' };
}

function isOneShot(fold: Fold): boolean {
  return fold.quirks.oneShotIsIdle && fold.toolCalls === 0 && fold.modelCalls <= 1;
}

function telemetryOf(fold: Fold, now: number, limits: Limits): SessionTelemetry {
  const waiting = stateOf(fold);
  const state: SessionState =
    waiting.kind === 'model' && isOneShot(fold)
      ? { kind: 'idle', since: fold.lastEventAt }
      : waiting;
  return {
    key: fold.key,
    slot: fold.slot,
    brief: fold.brief,
    model: fold.model,
    firstEventAt: fold.firstEventAt,
    lastEventAt: fold.lastEventAt,
    state,
    verdict: verdictOf(
      state,
      fold.errorsInRow,
      fold.lastErrorStatus,
      fold.lastEventAt,
      now,
      limits,
      fold.lastErrorAt >= fold.lastEventAt,
    ),
    counts: {
      modelCalls: fold.modelCalls,
      toolCalls: fold.toolCalls,
      apiErrors: fold.apiErrors,
      tokensIn: fold.tokensIn,
      tokensCached: fold.tokensCached,
      tokensOut: fold.tokensOut,
      cost: fold.cost,
      unpriced: [...fold.unpriced]
        .map(([model, tokens]) => ({ model, tokens }))
        .toSorted((a, b) => a.model.localeCompare(b.model)),
    },
    slow: {
      model: fold.modelTime,
      tools: fold.toolTime,
      firstToken: fold.firstTokenCount === 0 ? 0 : fold.firstTokenTotal / fold.firstTokenCount,
      slowestTools: fold.slowest,
    },
    reads: fold.reads,
  };
}

export interface SessionFolder {
  readonly add: (event: SessionEvent) => void;
  readonly sessions: (now: number, limits?: Limits) => readonly SessionTelemetry[];
}

export function sessionFolder(
  entries: readonly HarnessTelemetry[],
  layout?: ProcessLayout,
  prices?: PriceTable,
): SessionFolder {
  const folds = new Map<string, Fold>();
  const quirksOf = (harness: string): HarnessQuirks =>
    entries.find((entry) => entry.harness === harness)?.quirks ?? NO_QUIRKS;
  return {
    add: (event) => {
      const id = `${event.key.harness}:${event.key.sessionID}`;
      const fold = folds.get(id) ?? newFold(event, quirksOf(event.key.harness));
      folds.set(id, fold);
      addEvent(fold, event, layout, prices);
    },
    sessions: (now, limits = DEFAULT_LIMITS) =>
      [...folds.values()]
        .map((fold) => telemetryOf(fold, now, limits))
        .toSorted((first, second) => second.lastEventAt - first.lastEventAt),
  };
}
