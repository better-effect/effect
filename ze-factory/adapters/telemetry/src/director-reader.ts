import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isNumber, isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { Usage } from '@better-effect/zf-model/internal/documents.ts';
import { startedAtOf } from '@better-effect/zf-model/internal/model.ts';
import type { Limits } from '@better-effect/zf-model/internal/model.ts';
import type { Exec } from '@better-effect/zf-ports/internal/exec.ts';
import type {
  TelemetryCell,
  TelemetryReader,
  TelemetryLayout,
  TelemetryReading,
  TelemetryRun,
} from '@better-effect/zf-ports/internal/telemetry-types.ts';

export const TELEMETRY_TIMEOUT_MS = 60_000;
export const MIN_WINDOW_MINUTES = 10;
export const OTEL_PACKAGE = '@better-effect/zf-cli';
const MINUTE_MS = 60_000;

export interface TelemetryInput {
  readonly exec: Exec;
  readonly mainClone: string;
  readonly entry: string;
  readonly layout: TelemetryLayout;
  readonly limits: Limits;
  readonly now: number;
}
interface SessionRow {
  readonly slot: string;
  readonly lastEventAt: number;
  readonly verdict: string;
  readonly state: string;
  readonly tokensIn: number;
  readonly tokensOut: number;
  readonly cost: number;
}

export function otelEntry(resolve: (specifier: string) => string): string {
  return decodeURIComponent(new URL('./otel-report-main.ts', resolve(OTEL_PACKAGE)).pathname);
}

export function windowOf(starts: readonly number[], now: number): number {
  const oldest = Math.min(...starts);
  return Math.max(MIN_WINDOW_MINUTES, Math.ceil((now - oldest) / MINUTE_MS));
}

export function otelArgs(
  entry: string,
  layout: TelemetryLayout,
  window: number,
  limits: Limits,
): readonly string[] {
  return [
    '--conditions=@better-effect/source',
    entry,
    '--process-folder',
    layout.folder,
    '--process-entry',
    layout.entry,
    '--window',
    String(window),
    '--hung-tool',
    String(limits.hungTool / MINUTE_MS),
    '--hung-model',
    String(limits.hungModel / MINUTE_MS),
    '--all',
    '--json',
  ];
}

function kindOf(value: unknown): string | undefined {
  return isRecord(value) && isString(value['kind']) ? value['kind'] : undefined;
}

function countsOf(
  value: unknown,
): { readonly tokensIn: number; readonly tokensOut: number; readonly cost: number } | undefined {
  if (!isRecord(value)) return undefined;
  const { tokensIn, tokensOut, cost } = value;
  return isNumber(tokensIn) && isNumber(tokensOut) && isNumber(cost)
    ? { tokensIn, tokensOut, cost }
    : undefined;
}

function sessionRowOf(value: unknown): SessionRow | undefined {
  if (!isRecord(value)) return undefined;
  const { slot, lastEventAt } = value;
  const verdict = kindOf(value['verdict']);
  const state = kindOf(value['state']);
  const counts = countsOf(value['counts']);
  if (!isString(slot) || !isNumber(lastEventAt)) return undefined;
  if (verdict === undefined || state === undefined || counts === undefined) return undefined;
  return { slot, lastEventAt, verdict, state, ...counts };
}

function readingOf(rows: readonly SessionRow[]): TelemetryReading | undefined {
  const newest = rows.toSorted((a, b) => b.lastEventAt - a.lastEventAt)[0];
  if (newest === undefined) return undefined;
  return {
    state: newest.state,
    verdict: newest.verdict,
    lastEventAt: newest.lastEventAt,
    sessions: rows.length,
    tokensIn: rows.reduce((sum, row) => sum + row.tokensIn, 0),
    tokensOut: rows.reduce((sum, row) => sum + row.tokensOut, 0),
    cost: rows.reduce((sum, row) => sum + row.cost, 0),
  };
}

export function rowsOf(
  stdout: string,
  runs: readonly { readonly agentId: string; readonly startedAt: number }[],
): ReadonlyMap<string, TelemetryReading> | undefined {
  const parsed = parseJson(stdout);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const list = parsed.value['sessions'];
  if (!isArray(list)) return undefined;
  const sessions = list.map(sessionRowOf).filter((row) => row !== undefined);
  const rows = new Map<string, TelemetryReading>();
  for (const run of runs) {
    const mine = sessions.filter(
      (row) => row.slot === run.agentId && row.lastEventAt >= run.startedAt,
    );
    const reading = readingOf(mine);
    if (reading !== undefined) rows.set(run.agentId, reading);
  }
  return rows;
}

function everyNoData(runs: readonly TelemetryRun[]): Map<string, TelemetryCell> {
  return new Map<string, TelemetryCell>(runs.map((run) => [run.agentId, 'no-data']));
}

export function readTelemetry(
  input: TelemetryInput,
  runs: readonly TelemetryRun[],
): Op<ReadonlyMap<string, TelemetryCell>> {
  return op('read-telemetry')(async (ctx) => {
    const timed = runs.flatMap((run) => {
      const startedAt = startedAtOf(run.runId);
      return startedAt === undefined ? [] : [{ agentId: run.agentId, startedAt }];
    });
    const cells = everyNoData(runs);
    if (timed.length === 0) return cells;
    const window = windowOf(
      timed.map((run) => run.startedAt),
      input.now,
    );
    const called = await ctx.use(
      settle(
        input.exec({
          command: 'node',
          args: otelArgs(input.entry, input.layout, window, input.limits),
          cwd: input.mainClone,
          timeout: TELEMETRY_TIMEOUT_MS,
        }),
      ),
    );
    if (called.kind !== 'ok' || called.value.code !== 0) return cells;
    const rows = rowsOf(called.value.stdout, timed);
    if (rows === undefined) return cells;
    for (const [agentID, reading] of rows) cells.set(agentID, reading);
    return cells;
  });
}

export function usageOf(input: TelemetryInput, run: TelemetryRun): Op<Usage> {
  return op('usage-of')(async (ctx) => {
    const cells = await ctx.use(readTelemetry(input, [run]));
    const cell = cells.get(run.agentId);
    return cell === undefined || cell === 'no-data'
      ? { tokens: 'unknown', cost: 'unknown' }
      : { tokens: cell.tokensIn + cell.tokensOut, cost: cell.cost };
  });
}

export function telemetryReader(
  input: Omit<TelemetryInput, 'now'> & { readonly clock: () => number },
): TelemetryReader {
  const inputAt = (): TelemetryInput => ({ ...input, now: input.clock() });
  return {
    read: (runs) => readTelemetry(inputAt(), runs),
    usage: (run) => usageOf(inputAt(), run),
  };
}
