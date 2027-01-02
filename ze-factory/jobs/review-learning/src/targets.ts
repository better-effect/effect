import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobPassPorts } from '@better-effect/zf-job-contract';
import type { ThreadState } from '@better-effect/zf-ports';
import type { TrackerError } from '@better-effect/zf-model';
import { coverage } from './history.ts';
import type { Evidence } from './history.ts';

interface Origin {
  readonly discovery: true;
  readonly url: string;
  readonly createdAt: string;
  readonly source: number;
}
interface Target {
  readonly number: number;
  readonly kind: string;
  readonly state: string;
  readonly previous: string | undefined;
  readonly origins: readonly Origin[];
}
export interface TargetChanges {
  readonly inspected: readonly Target[];
  readonly stamps: readonly string[];
}
interface Snapshot {
  readonly targets: ReadonlyMap<number, string>;
  readonly frozen: readonly string[] | undefined;
}
function originOf(code: string, repository: string): Origin | undefined {
  const parts = /^([pi])(\d+)\.(\d+)\.(\d+)$/u.exec(code);
  if (!parts) return undefined;
  const source = Number(parts[2]);
  const at = Number(parts[4]);
  if (!Number.isSafeInteger(source) || !Number.isFinite(new Date(at).getTime())) return undefined;
  const path = parts[1] === 'p' ? 'pull' : 'issues';
  return {
    discovery: true,
    source,
    createdAt: new Date(at).toISOString(),
    url: `https://github.com/${repository}/${path}/${String(source)}#issuecomment-${String(parts[3])}`,
  };
}
function stamp(row: ThreadState, rows: readonly Evidence[], prior: string | undefined): string {
  const links = new Set(prior?.split(':').slice(2) ?? []);
  for (const r of rows) {
    if (!r.targets.includes(row.number)) continue;
    const kind = r.url.includes('/pull/') ? 'p' : 'i';
    links.add(`${kind}${String(r.source)}.${String(r.id)}.${String(Date.parse(r.createdAt))}`);
  }
  return [`${String(row.number)}=${row.kind}`, row.state, ...links].join(':');
}
function describe(
  stamps: readonly string[],
  prior: ReadonlyMap<number, string>,
  repository: string,
): TargetChanges {
  const inspected: Target[] = [];
  for (const text of stamps) {
    const [id = '', state = '', ...links] = text.split(':');
    const [n, kind = ''] = id.split('=');
    const number = Number(n);
    const origins = links.map((code) => originOf(code, repository)).filter((v) => v !== undefined);
    inspected.push({ number, kind, state, previous: prior.get(number)?.split(':')[1], origins });
  }
  return { inspected, stamps };
}
export function inspectTargets(
  ports: JobPassPorts,
  rows: readonly Evidence[],
  snapshot: Snapshot,
  active: () => boolean,
): Op<TargetChanges, TrackerError> {
  return op<{ errors: TrackerError }>('learning-targets')(async (ctx) => {
    const { targets: prior, frozen } = snapshot;
    const { repository } = ports.setup;
    if (frozen !== undefined) return describe(frozen, prior, repository);
    const lookup = ports.tracker.changes?.threadStates;
    const current = new Set(rows.flatMap((r) => r.targets));
    if (!lookup) return { inspected: [], stamps: [] };
    const numbers = [...new Set([...prior.keys(), ...current])].toSorted((a, b) => a - b);
    const stamps: string[] = [];
    for (let at = 0; at < numbers.length && active(); at += 50) {
      const page = await ctx.use(lookup(numbers.slice(at, at + 50)));
      for (const row of page) {
        const old = prior.get(row.number);
        const next = stamp(row, rows, old);
        if (next !== old || current.has(row.number)) stamps.push(next);
      }
    }
    return describe(stamps, prior, repository);
  });
}
export function withKnownTargets(
  changes: TargetChanges,
  recovered: readonly Evidence[],
  prior: ReadonlyMap<number, string>,
  repository: string,
): TargetChanges {
  const known = new Set(changes.inspected.map((t) => t.number));
  const restored: string[] = [];
  for (const n of new Set(recovered.flatMap((r) => r.targets))) {
    const stored = prior.get(n);
    if (stored !== undefined && !known.has(n)) restored.push(stored);
  }
  const { inspected } = describe(restored, prior, repository);
  return { inspected: [...changes.inspected, ...inspected], stamps: changes.stamps };
}
export function targetCounts(rows: readonly Evidence[], states: readonly Target[]): string {
  const refs = new Set([...rows.flatMap((r) => r.targets), ...states.map((s) => s.number)]);
  const issues = states.filter((s) => s.kind === 'Issue').length;
  const pulls = states.filter((s) => s.kind === 'PullRequest').length;
  const counts = `${String(issues)} confirmed issue targets, ${String(pulls)} pull references, ${String(refs.size - issues - pulls)} unresolved`;
  return [
    rows.length === 0 ? 'Revisiting prior filings' : coverage(rows),
    counts,
    `${String(states.filter((t) => t.state !== t.previous).length)} target changes`,
  ].join(', ');
}
