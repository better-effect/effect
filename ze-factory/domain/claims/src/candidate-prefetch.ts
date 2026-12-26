import { allSettled } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { readSnapshot } from './candidate-snapshot.ts';
import type { SnapshotRead } from './candidate-snapshot.ts';
import { prefetchItems } from '@better-effect/zf-ports';
import type { ClaimPorts } from './claim-io.ts';
import type { TickReads } from './tick-reads.ts';

export const PREFETCH_LIMIT = 5;

export interface PrefetchLine {
  readonly number: number;
  readonly pull: number | undefined;
}

export type Prefetched = ReadonlyMap<number, SnapshotRead>;

export function prefetchSnapshots(
  ports: ClaimPorts,
  lines: readonly PrefetchLine[],
  limit: number = PREFETCH_LIMIT,
  memo?: TickReads,
): Op<Prefetched> {
  return op('candidate-prefetch-snapshots')(async (ctx) => {
    const wanted = lines.slice(0, limit);
    const numbers = wanted
      .filter((line) => memo?.fresh(ports, { issue: line.number, pull: line.pull }) !== false)
      .map((line) => line.number);
    await ctx.use(prefetchItems(ports.tracker, numbers, numbers, true));
    const reads = await ctx.use(
      allSettled(
        wanted.map((line) => {
          const input = { issue: line.number, pull: line.pull };
          return memo === undefined ? readSnapshot(ports, input) : memo.snapshot(ports, input);
        }),
        { concurrency: limit },
      ),
    );
    const found = new Map<number, SnapshotRead>();
    for (const [index, read] of reads.entries()) {
      const line = wanted[index];
      if (line !== undefined && read.kind === 'ok') found.set(line.number, read.value);
    }
    return found;
  });
}
