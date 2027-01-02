import { isRecord, isString } from '@better-effect/kernel/guards';
import type { GateSample, GateLog } from '@better-effect/zf-job-contract';
import { DAY_MS, isoOf } from '@better-effect/zf-model';
import { finding } from './findings.ts';
import type { Finding } from './findings.ts';

const WEEK = 7 * DAY_MS;
export function weekEnd(now: number): number {
  const day = Math.floor(now / DAY_MS);
  return (day - ((day + 3) % 7)) * DAY_MS;
}

function previousOf(value: unknown): readonly GateSample[] {
  if (!isRecord(value) || !Array.isArray(value['samples'])) return [];
  const all: GateSample[] = [];
  for (const row of value['samples']) {
    if (!isRecord(row)) continue;
    const { gate, ms, at, run } = row;
    if (isString(gate) && isString(run) && typeof ms === 'number' && typeof at === 'number')
      all.push({ gate, ms, at, run });
  }
  return all;
}

export function combined(log: GateLog, value: unknown, now: number): readonly GateSample[] {
  const all = new Map<string, GateSample>();
  for (const sample of [...previousOf(value), ...log.samples]) {
    if (sample.at >= weekEnd(now) - 2 * WEEK && sample.at < now)
      all.set(JSON.stringify([sample.run, sample.gate, sample.at]), sample);
  }
  return [...all.values()];
}

function median(times: number[]): number {
  const ms = times.toSorted((a, b) => a - b);
  const middle = Math.floor(ms.length / 2);
  const high = ms[middle] ?? 0;
  return ms.length % 2 === 1 ? high : ((ms[middle - 1] ?? 0) + high) / 2;
}

interface Comparison {
  readonly lines: readonly string[];
  readonly hits: readonly Finding[];
  readonly partial: boolean;
}

function groupsOf(
  samples: readonly GateSample[],
  end: number,
): Map<string, { recent: number[]; before: number[] }> {
  const groups = new Map<string, { recent: number[]; before: number[] }>();
  for (const { at, gate, ms } of samples) {
    if (at < end - 2 * WEEK || at >= end) continue;
    const group = groups.get(gate) ?? { recent: [], before: [] };
    if (at >= end - WEEK) group.recent.push(ms);
    else group.before.push(ms);
    groups.set(gate, group);
  }
  return groups;
}

export function compare(
  samples: readonly GateSample[],
  end: number,
  slowPercent: number,
): Comparison {
  const groups = groupsOf(samples, end);
  const hits: Finding[] = [];
  const rows: { line: string; ms: number }[] = [];
  let partial = groups.size === 0;
  for (const [gate, { recent, before }] of groups) {
    if (recent.length === 0) {
      partial = true;
      rows.push({ line: `${gate}: not read vs ${String(median(before))} ms`, ms: -1 });
      continue;
    }
    const ms = median(recent);
    const was = median(before);
    const prefix = `${gate}: ${String(ms)} ms vs `;
    if (before.length === 0) {
      partial = true;
      rows.push({ line: `${prefix}not read`, ms });
      continue;
    }
    const line = `${prefix}${String(was)} ms (change ${String(ms - was)} ms, n=${String(recent.length)}/${String(before.length)})`;
    rows.push({ line, ms });
    if (ms > was && (ms - was) * 100 >= was * slowPercent) {
      hits.push({
        ...finding(
          ['slow', gate, isoOf(end)],
          `Investigate the slower ${gate} check`,
          `${line}. Median successful runner time over the seven days ending ${isoOf(end)} compared with the preceding seven days.`,
        ),
        group: `slow-${gate}`,
      });
    }
  }
  return {
    lines: rows.toSorted((a, b) => b.ms - a.ms).map((row) => row.line),
    hits,
    partial: partial || rows.length === 0,
  };
}
