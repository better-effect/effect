import type { Source } from './comparison.ts';
import type { InitialOrder } from '@better-effect/zf-job-contract';
import type { TrackerComment } from '@better-effect/zf-model';
import type { Evidence } from './history.ts';
import type { LearningWindow as Window } from '@better-effect/zf-process-rules';
import { evidenceOf, latestOf } from './history.ts';

export function inWindow(
  changed: readonly TrackerComment[],
  repository: string,
  window: Window,
  tracking: number,
): readonly Evidence[] {
  const latest = latestOf(changed);
  const from = Date.parse(window.since);
  const until = Date.parse(window.until);
  const selected = [...latest.values()].filter(
    (c) => Date.parse(c.updatedAt) >= from && Date.parse(c.updatedAt) < until,
  );
  return evidenceOf(selected, repository, window.threads).filter((r) => r.source !== tracking);
}

export function earlierOrders(
  orders: readonly InitialOrder[],
  rows: readonly Pick<Evidence, 'source' | 'createdAt'>[],
): readonly InitialOrder[] {
  const cutoff = new Map<number, number>();
  for (const row of rows) {
    const at = Date.parse(row.createdAt);
    const prior = cutoff.get(row.source);
    if (prior === undefined || prior < at) cutoff.set(row.source, at);
  }
  return orders.filter(
    (order) =>
      order.started < Math.max(cutoff.get(order.issue) ?? 0, cutoff.get(order.pull ?? 0) ?? 0),
  );
}

export function discoveryLine(rows: readonly Evidence[]): string {
  const first = new Map<number, number>();
  for (const row of rows) {
    if (row.discovery !== true) continue;
    const at = Date.parse(row.createdAt);
    first.set(row.source, Math.min(at, first.get(row.source) ?? at));
  }
  return `Discoveries ${[...first].map(([n, t]) => `${String(n)}=${String(t)}`).join(' ')}`;
}

export function previousDiscoveries(earliest: ReadonlyMap<number, number>): readonly Source[] {
  return [...earliest].map(([source, time]) => ({
    source,
    createdAt: new Date(time).toISOString(),
    discovery: true,
    url: '',
  }));
}
