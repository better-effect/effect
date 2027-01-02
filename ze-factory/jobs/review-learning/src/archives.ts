import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { InitialOrder, JobFault, JobPassPorts } from '@better-effect/zf-job-contract';
import type { Source } from './comparison.ts';
import { firstDiscovery } from './comparison.ts';
import type { Evidence } from './history.ts';
import { digest, evidenceOf } from './history.ts';
import { previousDiscoveries, earlierOrders } from './selection.ts';

interface ArchiveWindow {
  readonly coveredOrders: ReadonlySet<string>;
  readonly earliest: ReadonlyMap<number, number>;
  readonly since: string;
}

export interface Selection {
  readonly orders: readonly InitialOrder[];
  readonly recovered: readonly Evidence[];
}

export function orderKeys(orders: readonly InitialOrder[]): string[] {
  return orders.filter((o) => o.fingerprint !== undefined).map((o) => digest(o));
}

function missingSources(
  pending: readonly InitialOrder[],
  previous: ReadonlyMap<number, number>,
): ReadonlySet<number> {
  const sources = new Set<number>();
  for (const order of pending) {
    for (const n of [order.issue, order.pull]) {
      if (n !== undefined && previous.has(n)) sources.add(n);
    }
  }
  return sources;
}

function pastFindings(
  ports: JobPassPorts,
  window: ArchiveWindow,
  pending: readonly InitialOrder[],
  active: () => boolean,
): Op<readonly Evidence[], JobFault> {
  return op<{ errors: JobFault }>('learning-past-findings')(async (ctx) => {
    const missing = missingSources(pending, window.earliest);
    const recovered: Evidence[] = [];
    for (const source of missing) {
      if (!active()) break;
      const comments = await ctx.use(ports.tracker.comments(source));
      for (const row of evidenceOf(comments, ports.setup.repository)) {
        if (
          row.source === source &&
          row.discovery &&
          Date.parse(row.updatedAt) < Date.parse(window.since)
        )
          recovered.push(row);
      }
    }
    return recovered;
  });
}

export function selectArchives(
  ports: JobPassPorts,
  window: ArchiveWindow,
  inputs: readonly Source[],
  active: () => boolean,
): Op<Selection, JobFault> {
  return op<{ errors: JobFault }>('learning-archives')(async (ctx) => {
    const previous = previousDiscoveries(window.earliest);
    const sources = [...inputs, ...previous];
    if (!ports.initialOrders || sources.length === 0 || !active())
      return { orders: [], recovered: [] };
    const threads = new Set(sources.map((s) => s.source));
    const archive = await ctx.use(ports.initialOrders(threads, active));
    const candidates = archive.filter((o) => o.started < firstDiscovery(o, sources));
    const live = earlierOrders(
      candidates,
      inputs.filter((s) => s.discovery),
    );
    const pending = candidates.filter(
      (o) =>
        !live.includes(o) && o.fingerprint !== undefined && !window.coveredOrders.has(digest(o)),
    );
    const prior = await ctx.use(pastFindings(ports, window, pending, active));
    const unseen = earlierOrders(pending, prior).filter(
      (o) => o.started < firstDiscovery(o, prior),
    );
    const recovered = prior.filter((row) =>
      unseen.some((o) => o.issue === row.source || o.pull === row.source),
    );
    const orders = [...live, ...unseen].filter((o) => o.started < firstDiscovery(o, recovered));
    return { orders, recovered };
  });
}
