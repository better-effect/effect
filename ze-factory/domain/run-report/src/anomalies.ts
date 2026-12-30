import { isArray, isNumber, isRecord } from '@better-effect/kernel/guards';
import { detailNumber, detailText } from './events.ts';
import type { ReportEvent } from './events.ts';
import type { ActivityLimits, Anomaly, RunFacts, RunRow } from './activity-types.ts';
import { NOT_TOLD, lastPick, pickReason } from './director-idle.ts';
import type { DirectorLife } from './director-life.ts';
import { normalizedLine } from './rounds.ts';
import { clipped, overlapMs } from './spans.ts';
import type { Span } from './spans.ts';
import { counted, groupBy } from './stats.ts';

const MINUTE_MS = 60_000;
const SHA_SHOWN = 7;
const GATE_LOG: Readonly<RegExp> = Object.freeze(/^gate-(\d+)-(.+)\.log$/u);

function minutes(ms: number): string {
  return (ms / MINUTE_MS).toFixed(0);
}

function nameOf(run: RunRow): string {
  return `#${String(run.issue ?? '?')} ${run.state ?? 'unknown'} (${run.slot})`;
}

function longRuns(facts: readonly RunFacts[], limits: ActivityLimits): readonly Anomaly[] {
  return facts
    .filter(({ row }) => row.totalMs > limits.longRunMs)
    .map(({ row }) => ({
      kind: 'long-run',
      text: `${nameOf(row)} took ${minutes(row.totalMs)} min, the limit is ${minutes(limits.longRunMs)}`,
    }));
}

function failureText(event: ReportEvent): string {
  return normalizedLine(
    (detailText(event, 'why') ?? '').replaceAll(/\s*\[[^\]]*cache[^\]]*\]/gu, ''),
  );
}

function failuresOf({ events, jobs }: RunFacts): readonly string[] {
  const told = events.flatMap((event) => {
    if (event.event === 'generate-failed') {
      return [`${detailText(event, 'command') ?? 'a generator'}\u0000${failureText(event)}`];
    }
    if (event.event !== 'gate-failure-repeated') return [];
    const gate = `gate ${detailText(event, 'gate') ?? 'unknown'}`;
    return [`${gate}\u0000again`, `${gate}\u0000again`];
  });
  const failed = jobs.filter((job) => job.result === 'failed');
  return [
    ...told,
    ...failed.map((job) => `${normalizedLine(job.label ?? 'a heavy job')}\u0000job`),
  ];
}

function sameFailures(facts: readonly RunFacts[]): readonly Anomaly[] {
  return facts.flatMap((each) =>
    counted(failuresOf(each))
      .filter(([, count]) => count > 1)
      .map(([key, count]) => ({
        kind: 'same-failure' as const,
        text: `${nameOf(each.row)}: \`${key.split('\u0000')[0] ?? ''}\` failed ${String(count)} times with the same failure`,
      })),
  );
}

function ranOnTree(each: RunFacts, limits: ActivityLimits): readonly Anomaly[] {
  const ran = each.events.filter(
    (event) =>
      event.event === 'gate-ran' &&
      detailText(event, 'result') === 'ok' &&
      (detailNumber(event, 'ms') ?? 0) >= limits.gateMs,
  );
  const keys = ran.map((event) =>
    [detailText(event, 'gate') ?? '', detailText(event, 'head') ?? ''].join('\u0000'),
  );
  return counted(keys)
    .filter(([, count]) => count > 1)
    .map(([key, count]) => {
      const [gate = '', head = ''] = key.split('\u0000');
      return {
        kind: 'gate-twice',
        text: `${nameOf(each.row)}: gate ${gate} ran ${String(count)} times on the tree ${head.slice(0, SHA_SHOWN)}`,
      };
    });
}

function ranInRounds(each: RunFacts): readonly Anomaly[] {
  const gates = each.jobs.flatMap((job) => {
    const found = GATE_LOG.exec(job.label ?? '');
    if (found === null || job.run === undefined) return [];
    return [{ gate: found[2] ?? '', round: found[1] ?? '', ms: job.run.to - job.run.from }];
  });
  const again = [...groupBy(gates, (row) => row.gate).entries()]
    .map(([gate, rows]) => ({
      gate,
      rounds: new Set(rows.map((row) => row.round)).size,
      ms: rows.reduce((total, row) => total + row.ms, 0),
    }))
    .filter((row) => row.rounds > 1);
  if (again.length === 0) return [];
  const list = again.map((row) => `${row.gate} ${String(row.rounds)}x ${minutes(row.ms)} min`);
  return [
    {
      kind: 'gate-twice',
      text: `${nameOf(each.row)}: gates ran in more than one round, and this old log does not name the tree: ${list.join(', ')}`,
    },
  ];
}

function gatesTwice(facts: readonly RunFacts[], limits: ActivityLimits): readonly Anomaly[] {
  return facts.flatMap((each) =>
    each.events.some((event) => event.event === 'gate-ran')
      ? ranOnTree(each, limits)
      : ranInRounds(each),
  );
}

export interface FreeInput {
  readonly events: readonly ReportEvent[];
  readonly runs: readonly RunRow[];
  readonly life: DirectorLife;
  readonly window: Span;
}

function gapsOf(slot: string, runs: readonly RunRow[], window: Span): readonly Span[] {
  const own = runs.filter((run) => run.slot === slot).toSorted((a, b) => a.from - b.from);
  const edges = [window.from, ...own.map((run) => run.to)];
  return edges.flatMap((from, index) => {
    const to = own[index]?.from ?? window.to;
    const cut = clipped({ from, to }, window);
    return cut === undefined ? [] : [cut];
  });
}

function freeReason(gap: Span, slot: string, input: FreeInput): string {
  const { life } = input;
  const half = (gap.to - gap.from) / 2;
  if (overlapMs(life.drains, gap) >= half) return 'drain';
  if (overlapMs(life.downs, gap) >= half) return 'restart';
  const picks = input.events.filter((event) => event.event === 'pick-empty');
  const pick = lastPick(picks, slot, gap.from, gap.to);
  return pick === undefined ? NOT_TOLD : pickReason(pick);
}

function freeSlots(input: FreeInput, limits: ActivityLimits): readonly Anomaly[] {
  const picks = input.events.filter((event) => event.event === 'pick-empty');
  const slots = new Set([
    ...input.runs.map((run) => run.slot),
    ...picks.flatMap(({ slot }) => (slot === undefined ? [] : [slot])),
  ]);
  const found = [...slots].flatMap((slot) =>
    gapsOf(slot, input.runs, input.window)
      .filter((gap) => gap.to - gap.from > limits.freeSlotMs)
      .flatMap((gap) => {
        const seen = picks.findLast((pick) => pick.at <= gap.to);
        const listed = seen === undefined ? 0 : (detailNumber(seen, 'lines') ?? 0);
        return listed > 0 ? [{ slot, listed, reason: freeReason(gap, slot, input) }] : [];
      }),
  );
  return [...groupBy(found, (row) => row.reason).entries()].map(([reason, rows]) => ({
    kind: 'free-slot',
    text: `${String(new Set(rows.map((row) => row.slot)).size)} slots were free over ${minutes(limits.freeSlotMs)} min while up to ${String(Math.max(...rows.map((row) => row.listed)))} items were listed: ${reason}`,
  }));
}

function reasonsText(reasons: unknown): string {
  if (!isRecord(reasons)) return 'no reason in the log';
  return Object.entries(reasons)
    .flatMap(([reason, count]) => (isNumber(count) ? [`${reason} ${String(count)}`] : []))
    .join(', ');
}

function unstaffedDecisions(events: readonly ReportEvent[]): readonly Anomaly[] {
  const last = events.findLast((event) => event.event === 'decide-unstaffed');
  const count = last === undefined ? 0 : (detailNumber(last, 'unstaffed') ?? 0);
  if (last === undefined || count === 0) return [];
  const { issues, vendors } = last.detail;
  const numbers = isArray(issues) ? issues.filter(isNumber).map((n) => `#${String(n)}`) : [];
  const told = isRecord(vendors)
    ? Object.entries(vendors).map(([vendor, reasons]) => `${vendor}: ${reasonsText(reasons)}`)
    : [];
  return [
    {
      kind: 'decide-unstaffed',
      text: `${String(count)} of ${String(detailNumber(last, 'open') ?? count)} open decision issues have no slot that may pick${numbers.length === 0 ? '' : ` (${numbers.join(', ')})`}${told.length === 0 ? '' : `; ${told.join('; ')}`}`,
    },
  ];
}

export function anomaliesOf(
  facts: readonly RunFacts[],
  free: FreeInput,
  limits: ActivityLimits,
): readonly Anomaly[] {
  return [
    ...longRuns(facts, limits),
    ...sameFailures(facts),
    ...gatesTwice(facts, limits),
    ...freeSlots(free, limits),
    ...unstaffedDecisions(free.events),
  ];
}
