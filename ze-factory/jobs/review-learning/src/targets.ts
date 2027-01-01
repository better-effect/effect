import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobPassPorts } from '@better-effect/zf-job-contract';
import type { ThreadState } from '@better-effect/zf-ports';
import type { TrackerError } from '@better-effect/zf-model';
import type { Evidence } from './history.ts';

export interface TargetChanges {
  readonly inspected: readonly ThreadState[];
  readonly changed: readonly ThreadState[];
}
export function stamp(row: ThreadState): string {
  return `${String(row.number)}=${row.kind}:${row.state}:${row.updatedAt}`;
}
export function inspectTargets(
  ports: JobPassPorts,
  rows: readonly Evidence[],
  prior: ReadonlyMap<number, string>,
  active: () => boolean,
): Op<TargetChanges, TrackerError> {
  return op<{ errors: TrackerError }>('learning-targets')(async (ctx) => {
    const feed = ports.tracker.changes;
    const lookup = feed?.threadStates;
    const current = new Set(rows.flatMap((r) => r.targets));
    if (!lookup) return { inspected: [], changed: [] };
    const numbers = [...new Set([...prior.keys(), ...current])].toSorted((a, b) => a - b);
    const inspected: ThreadState[] = [];
    const changed: ThreadState[] = [];
    for (let at = 0; at < numbers.length && active(); at += 50) {
      const page = await ctx.use(lookup(numbers.slice(at, at + 50)));
      for (const row of page) {
        const fresh = stamp(row) !== prior.get(row.number);
        if (fresh || current.has(row.number)) inspected.push(row);
        if (fresh) changed.push(row);
      }
    }
    return { inspected, changed };
  });
}
export function targetCounts(rows: readonly Evidence[], states: readonly ThreadState[]): string {
  const refs = new Set(rows.flatMap((r) => r.targets));
  const count = (kind: ThreadState['kind']) =>
    states.filter((s) => refs.has(s.number) && s.kind === kind).length;
  const issues = count('Issue');
  const pulls = count('PullRequest');
  const unresolved = refs.size - issues - pulls;
  return `${String(issues)} confirmed issue targets, ${String(pulls)} pull references, ${String(unresolved)} unresolved`;
}
