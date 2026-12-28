import { op, run as runOp } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isNumber, isRecord, isString } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { sameModelOrFamily } from '@better-effect/tools-pick';
import type { UnpricedUse, Usage, Limits } from '@better-effect/zf-model';
import {
  gapUsage,
  MINUTE_MS,
  reportedUsage,
  startedAtOf,
  TELEMETRY_STALE_MS,
} from '@better-effect/zf-model';
import { plainModelOf } from '@better-effect/zf-pricing';
import type {
  Exec,
  TelemetryCell,
  TelemetryReader,
  TelemetryLayout,
  TelemetryReading,
  TelemetryRun,
} from '@better-effect/zf-ports';
import { needOf, scanShare } from './scan-share.ts';
import type { ScanAnswer, ScanShare } from './scan-share.ts';

export const TELEMETRY_TIMEOUT_MS = 60_000;
export const MIN_WINDOW_MINUTES = 10;
export const LOOP_MARGIN_MINUTES = 5;
export const OTEL_PACKAGE = '@better-effect/zf-cli';

export interface TelemetryInput {
  readonly exec: Exec;
  readonly mainClone: string;
  readonly entry: string;
  readonly layout: TelemetryLayout;
  readonly limits: Limits;
  readonly now: number;
  readonly share?: ScanShare;
}
interface Counts {
  readonly tokensIn: number;
  readonly tokensCached: number;
  readonly tokensOut: number;
  readonly cost: number;
  readonly unpriced: readonly UnpricedUse[];
}
interface SessionRow extends Counts {
  readonly slot: string;
  readonly firstEventAt: number;
  readonly lastEventAt: number;
  readonly verdict: string;
  readonly state: string;
}
interface TimedRun {
  readonly agentId: string;
  readonly startedAt: number;
  readonly endedAt?: number;
}

export function otelEntry(resolve: (specifier: string) => string): string {
  return decodeURIComponent(new URL('./otel-report-main.ts', resolve(OTEL_PACKAGE)).pathname);
}

export function windowOf(starts: readonly number[], now: number, bound?: number): number {
  const oldest = Math.min(...starts);
  const age = Math.ceil((now - oldest) / MINUTE_MS);
  return Math.max(MIN_WINDOW_MINUTES, bound === undefined ? age : Math.min(age, bound));
}

export function loopBound(limits: Limits): number {
  return Math.ceil(Math.max(limits.hungTool, limits.hungModel) / MINUTE_MS) + LOOP_MARGIN_MINUTES;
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
    ...(layout.jobs === undefined ? [] : ['--jobs-folder', layout.jobs]),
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

function countsOf(value: unknown): Counts | undefined {
  if (!isRecord(value)) return undefined;
  const { tokensIn, tokensCached, tokensOut, cost, unpriced } = value;
  if (!isNumber(tokensIn) || !isNumber(tokensCached) || !isNumber(tokensOut)) return undefined;
  if (!isNumber(cost) || !isArray(unpriced)) return undefined;
  const uses = unpriced.flatMap((use): readonly UnpricedUse[] =>
    isRecord(use) && isString(use['model']) && isNumber(use['tokens'])
      ? [{ model: use['model'], tokens: use['tokens'] }]
      : [],
  );
  return { tokensIn, tokensCached, tokensOut, cost, unpriced: uses };
}

function mergedUnpriced(rows: readonly SessionRow[]): readonly UnpricedUse[] {
  const sums = new Map<string, number>();
  for (const use of rows.flatMap((row) => row.unpriced)) {
    sums.set(use.model, (sums.get(use.model) ?? 0) + use.tokens);
  }
  return [...sums]
    .map(([model, tokens]) => ({ model, tokens }))
    .toSorted((a, b) => a.model.localeCompare(b.model));
}

function sessionRowOf(value: unknown): SessionRow | undefined {
  if (!isRecord(value)) return undefined;
  const { slot, firstEventAt, lastEventAt } = value;
  const verdict = kindOf(value['verdict']);
  const state = kindOf(value['state']);
  const counts = countsOf(value['counts']);
  if (!isString(slot) || !isNumber(firstEventAt) || !isNumber(lastEventAt)) return undefined;
  if (verdict === undefined || state === undefined || counts === undefined) return undefined;
  return { slot, firstEventAt, lastEventAt, verdict, state, ...counts };
}

function sumOf(
  rows: readonly SessionRow[],
  key: 'tokensIn' | 'tokensCached' | 'tokensOut' | 'cost',
): number {
  return rows.reduce((sum, row) => sum + row[key], 0);
}

function readingOf(
  rows: readonly SessionRow[],
  pricesChecked: string | undefined,
): TelemetryReading | undefined {
  const newest = rows.toSorted((a, b) => b.lastEventAt - a.lastEventAt)[0];
  if (newest === undefined) return undefined;
  return {
    state: newest.state,
    verdict: newest.verdict,
    lastEventAt: newest.lastEventAt,
    sessions: rows.length,
    tokensIn: sumOf(rows, 'tokensIn'),
    tokensCached: sumOf(rows, 'tokensCached'),
    tokensOut: sumOf(rows, 'tokensOut'),
    cost: sumOf(rows, 'cost'),
    unpriced: mergedUnpriced(rows),
    pricesChecked,
  };
}

function checkedOf(value: UnknownRecord): string | undefined {
  const prices = value['prices'];
  return isRecord(prices) && isString(prices['checked']) ? prices['checked'] : undefined;
}

function isWithin(row: SessionRow, run: TimedRun): boolean {
  return (
    row.slot === run.agentId &&
    row.lastEventAt >= run.startedAt &&
    row.firstEventAt >= run.startedAt &&
    (run.endedAt === undefined || row.firstEventAt <= run.endedAt)
  );
}

export function rowsOf(
  stdout: string,
  runs: readonly TimedRun[],
): ReadonlyMap<string, TelemetryReading> | undefined {
  const parsed = parseJson(stdout);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const list = parsed.value['sessions'];
  if (!isArray(list)) return undefined;
  const sessions = list.map(sessionRowOf).filter((row) => row !== undefined);
  const rows = new Map<string, TelemetryReading>();
  const checked = checkedOf(parsed.value);
  for (const run of runs) {
    const reading = readingOf(
      sessions.filter((row) => isWithin(row, run)),
      checked,
    );
    if (reading !== undefined) rows.set(run.agentId, reading);
  }
  return rows;
}

function everyNoData(runs: readonly TelemetryRun[]): Map<string, TelemetryCell> {
  return new Map<string, TelemetryCell>(runs.map((run) => [run.agentId, 'no-data']));
}

export interface Scanned {
  readonly cells: ReadonlyMap<string, TelemetryCell>;
  readonly failed?: string;
}

function timedOf(runs: readonly TelemetryRun[]): readonly TimedRun[] {
  return runs.flatMap((each) => {
    const startedAt = startedAtOf(each.runId);
    if (startedAt === undefined) return [];
    return [
      each.endedAt === undefined
        ? { agentId: each.agentId, startedAt }
        : { agentId: each.agentId, startedAt, endedAt: each.endedAt },
    ];
  });
}

async function execScan(
  input: TelemetryInput,
  window: number,
  signal: AbortSignal,
): Promise<ScanAnswer> {
  const called = await runOp(
    input.exec({
      command: 'node',
      args: otelArgs(input.entry, input.layout, window, input.limits),
      cwd: input.mainClone,
      timeout: TELEMETRY_TIMEOUT_MS,
    }),
    {},
    { signal },
  );
  if (called.kind === 'failure') return { kind: 'failed', reason: called.error.message };
  if (called.kind !== 'ok')
    return { kind: 'failed', reason: `the command ended as ${called.kind}` };
  if (called.value.code !== 0) {
    return { kind: 'failed', reason: `the command exited with code ${String(called.value.code)}` };
  }
  return { kind: 'ok', stdout: called.value.stdout };
}

export function scanTelemetry(
  input: TelemetryInput,
  runs: readonly TelemetryRun[],
  bound?: number,
): Op<Scanned> {
  return op('scan-telemetry')(async (ctx) => {
    const timed = timedOf(runs);
    const cells = everyNoData(runs);
    if (timed.length === 0) return { cells };
    const window = windowOf(
      timed.map((each) => each.startedAt),
      input.now,
      bound,
    );
    const need = needOf(
      input.now,
      input.now - window * MINUTE_MS,
      timed.map((each) => each.endedAt),
    );
    const share = input.share ?? scanShare();
    const answer = await share.answer(
      need,
      input.now,
      async () => await execScan(input, window, ctx.signal),
    );
    if (answer.kind === 'failed') return { cells, failed: answer.reason };
    const rows = rowsOf(answer.stdout, timed);
    if (rows === undefined) return { cells, failed: 'the report is not readable' };
    for (const [agentID, reading] of rows) cells.set(agentID, reading);
    return { cells };
  });
}

export function readTelemetry(
  input: TelemetryInput,
  runs: readonly TelemetryRun[],
): Op<ReadonlyMap<string, TelemetryCell>> {
  return op('read-telemetry')(async (ctx) => (await ctx.use(scanTelemetry(input, runs))).cells);
}

function ownUnpriced(cell: TelemetryReading, model: string | undefined): boolean {
  if (model === undefined) return false;
  const own = plainModelOf(model);
  return cell.unpriced.some((use) => sameModelOrFamily(plainModelOf(use.model), own));
}

function usageOfCell(cell: TelemetryCell | undefined, run: TelemetryRun): Usage {
  if (cell === undefined || cell === 'no-data') return gapUsage('no-telemetry', 'unknown');
  const price = cell.pricesChecked ?? 'unknown';
  if (cell.tokensIn + cell.tokensCached + cell.tokensOut === 0) {
    return gapUsage('no-telemetry', price);
  }
  return reportedUsage(
    cell,
    ownUnpriced(cell, run.model) ? 'unpriced' : cell.cost,
    price,
    cell.unpriced,
  );
}

export function usageOf(input: TelemetryInput, run: TelemetryRun): Op<Usage> {
  return op('usage-of')(async (ctx) => {
    const cells = await ctx.use(readTelemetry(input, [run]));
    return usageOfCell(cells.get(run.agentId), run);
  });
}

interface Good {
  readonly runId: string;
  readonly at: number;
  readonly cell: TelemetryReading;
}

function remembered(
  good: Map<string, Good>,
  runs: readonly TelemetryRun[],
  scanned: Scanned,
  now: number,
): ReadonlyMap<string, TelemetryCell> {
  if (scanned.failed === undefined) {
    for (const each of runs) {
      const cell = scanned.cells.get(each.agentId);
      if (cell === undefined || cell === 'no-data') good.delete(each.agentId);
      else good.set(each.agentId, { runId: each.runId, at: now, cell });
    }
    return scanned.cells;
  }
  return new Map<string, TelemetryCell>(
    runs.map((each) => {
      const last = good.get(each.agentId);
      const fresh = last?.runId === each.runId && now - last.at <= TELEMETRY_STALE_MS;
      return [each.agentId, fresh ? last.cell : 'no-data'];
    }),
  );
}

export function telemetryReader(
  input: Omit<TelemetryInput, 'now' | 'share'> & {
    readonly clock: () => number;
    readonly onFailure?: (reason: string) => void;
  },
): TelemetryReader {
  const share = scanShare();
  const good = new Map<string, Good>();
  const inputAt = (): TelemetryInput => ({ ...input, share, now: input.clock() });
  return {
    read: (runs) =>
      op('telemetry-read')(async (ctx) => {
        const at = inputAt();
        const scanned = await ctx.use(scanTelemetry(at, runs, loopBound(input.limits)));
        if (scanned.failed !== undefined) input.onFailure?.(scanned.failed);
        return remembered(good, runs, scanned, at.now);
      }),
    usage: (run) => usageOf(inputAt(), run),
  };
}
