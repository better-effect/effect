import { all } from '@better-effect/core';
import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  DEFAULT_LIMITS,
  mergedUsage,
  report,
  traceUsageEvents,
  usageOfRecord,
} from '@better-effect/tools-otel-report';
import type { SessionTelemetry, UsageEvent } from '@better-effect/tools-otel-report';
import { readPrices } from './airlocks/prices.ts';
import { claimMarkers, pullOfIssue } from './airlocks/tracker.ts';
import type { GhRead } from './airlocks/tracker.ts';
import { claimWindowsOf, costText, costView } from './cost.ts';
import type { ClaimWindow } from './cost-model.ts';
import type { SessionLink, SlotRuns } from './model.ts';
import { slotByThread } from './run-verdicts.ts';

export const LEASE_MARGIN = 7_200_000;
export const DESK_BRIEF = Object.freeze(/question desk|questions are open/iu);
export const DESK_SLOT = 'desk';
export const LINE_PREFIX = 'worker-report:';
export const PULL_CONCURRENCY = 16;

export interface CostTelemetry {
  readonly sessions: readonly SessionTelemetry[];
  readonly usage: readonly UsageEvent[];
}

export interface CostRequest {
  readonly directory: string;
  readonly window: number;
  readonly now: number;
  readonly repository: string;
  readonly prices: string;
  readonly json: boolean;
  readonly runs: readonly SlotRuns[] | undefined;
  readonly links: readonly SessionLink[] | undefined;
  readonly read?: GhRead | undefined;
}

export interface CostOutcome {
  readonly ok: boolean;
  readonly text: string;
}

type Links = Pick<CostRequest, 'links' | 'runs'>;

function slotOfSession(session: SessionTelemetry, request: Links): string | undefined {
  if (session.slot !== undefined) return session.slot;
  const link = request.links?.find((found) => found.session === session.key.sessionID);
  const linked = slotByThread(link, request.runs);
  if (linked !== undefined) return linked;
  return DESK_BRIEF.test(session.brief ?? '') ? DESK_SLOT : undefined;
}

export function slotsOf(
  sessions: readonly SessionTelemetry[],
  usage: readonly UsageEvent[],
  request: Links,
): ReadonlyMap<string, string> {
  const slots = new Map<string, string>();
  for (const session of sessions) {
    const slot = slotOfSession(session, request);
    if (slot !== undefined) slots.set(session.key.sessionID, slot);
  }
  for (const event of usage) {
    if (slots.has(event.sessionID)) continue;
    const link = request.links?.find((found) => found.session === event.sessionID);
    const slot = slotByThread(link, request.runs);
    if (slot !== undefined) slots.set(event.sessionID, slot);
  }
  return slots;
}

export const costTelemetry = (directory: string, window: number, now: number): Op<CostTelemetry> =>
  op('cost-telemetry')(async (ctx) => {
    const logUsage: UsageEvent[] = [];
    const telemetry = await ctx.use(
      report(
        {
          directory,
          window,
          limits: DEFAULT_LIMITS,
          slot: undefined,
          session: undefined,
          all: true,
          json: false,
        },
        now,
        [],
        (record) => {
          const event = usageOfRecord(record);
          if (event !== undefined) logUsage.push(event);
        },
      ),
    );
    const traces = await ctx.use(traceUsageEvents(directory, now - window));
    return {
      sessions: telemetry.kind === 'ok' ? telemetry.value.sessions : [],
      usage: mergedUsage(logUsage, traces),
    };
  });

const windowsOf = (request: CostRequest): Op<readonly ClaimWindow[] | undefined> =>
  op('cost-windows')(async (ctx) => {
    const since = request.now - request.window - LEASE_MARGIN;
    const read = await ctx.use(settle(claimMarkers(request.repository, since, request.read)));
    if (read.kind === 'ok') return claimWindowsOf(read.value, request.now);
    return read.kind === 'failure' ? undefined : panic(causeOf(read));
  });

const pullsOf = (
  request: CostRequest,
  issues: readonly number[],
): Op<ReadonlyMap<number, number>> =>
  op('cost-pulls')(async (ctx) => {
    const answers = await ctx.use(
      all(
        issues.map((issue) => pullOfIssue(request.repository, issue, request.read)),
        { concurrency: PULL_CONCURRENCY },
      ),
    );
    const pulls = new Map<number, number>();
    for (const [index, pull] of answers.entries()) {
      const issue = issues[index];
      if (pull !== undefined && issue !== undefined) pulls.set(issue, pull);
    }
    return pulls;
  });

interface GithubFacts {
  readonly windows: readonly ClaimWindow[] | undefined;
  readonly pulls: ReadonlyMap<number, number>;
}

const githubOf = (request: CostRequest): Op<GithubFacts> =>
  op('cost-github')(async (ctx) => {
    const windows = await ctx.use(windowsOf(request));
    const from = request.now - request.window;
    const issues = [
      ...new Set((windows ?? []).filter((found) => found.to >= from).map((found) => found.issue)),
    ].toSorted((first, second) => first - second);
    return { windows, pulls: await ctx.use(pullsOf(request, issues)) };
  });

export const costReport = (request: CostRequest): Op<CostOutcome> =>
  op('cost-report')(async (ctx) => {
    const prices = readPrices(request.prices);
    if (prices.kind !== 'ok') {
      const reason = prices.kind === 'failure' ? prices.error.message : 'the price table failed';
      return { ok: false, text: `${LINE_PREFIX} ${reason}` };
    }
    const [{ sessions, usage }, { windows, pulls }] = await ctx.use(
      all([costTelemetry(request.directory, request.window, request.now), githubOf(request)]),
    );
    const view = costView({
      usage,
      slots: slotsOf(sessions, usage, request),
      windows: windows ?? [],
      pulls,
      prices: prices.value,
    });
    const sources = {
      prices: request.prices,
      claimWindows: windows === undefined ? 'not-read' : 'ok',
    };
    if (request.json) return { ok: true, text: JSON.stringify({ ...view, sources }, undefined, 1) };
    return {
      ok: true,
      text: [
        costText(view),
        ...(windows === undefined
          ? ['claim windows: not read, so every slot session is in the not linked row']
          : []),
        `prices: ${request.prices}`,
      ].join('\n'),
    };
  });
