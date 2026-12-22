import {
  candidates,
  comparePicks,
  priorityOf,
  stateOf,
  issueOfPull,
  PRIORITY_ORDER,
} from '@better-effect/tools-pick';
import type { Board, Candidate, Worker } from '@better-effect/tools-pick';
import type { Queue } from './workflow.ts';

export interface Bypass {
  readonly number: number;
  readonly title: string;
  readonly pull: number | undefined;
  readonly reason: string;
  readonly priority: string;
  readonly stage: string;
}
export interface OrderEvidence {
  readonly factors: Readonly<Record<number, string>>;
  readonly bypassed: readonly Bypass[];
}
function factorsFor(c: Candidate, conflicts: ReadonlySet<number>): string {
  const pr = c.pull === undefined ? 'No PR' : 'Open PR';
  const status = conflicts.has(c.issue.number) ? 'Conflict first' : pr;
  const hold = c.held ? 'Held by work limits' : 'Within work limits';
  return `${status} · ${hold} · Blocks ${String(c.dependents)} · Opened ${c.issue.createdAt.replace('T', ' ').replace('Z', ' UTC')}`;
}
function linkedPulls(board: Board): Map<number, number> {
  const pulls = new Map<number, number>();
  for (const p of board.pulls) {
    const id = issueOfPull(p);
    if (id !== undefined && !pulls.has(id)) pulls.set(id, p.number);
  }
  return pulls;
}
function skipped(
  board: Board,
  ranked: ReadonlyMap<number, Candidate>,
  queue: Queue,
  reasons: ReadonlyMap<number, string>,
): Bypass[] {
  const pulls = linkedPulls(board);
  const picked = new Set(queue.items.map((p) => p.number));
  const threshold = Math.max(-1, ...queue.items.map((p) => PRIORITY_ORDER.indexOf(p.priority)));
  const rows: Bypass[] = [];
  for (const i of board.issues) {
    if (picked.has(i.number)) continue;
    const priority = priorityOf(i);
    const pull = pulls.get(i.number);
    if (threshold >= 0 && PRIORITY_ORDER.indexOf(priority) >= threshold && pull === undefined)
      continue;
    const stage = stateOf(i) ?? 'no stage';
    const c = ranked.get(i.number);
    const reason = reasons.get(i.number) ?? laterReason(c);
    rows.push({ number: i.number, title: i.title, pull, priority, stage, reason });
  }
  return rows.toSorted(
    (a, b) => PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority),
  );
}
function laterReason(c: Candidate | undefined): string {
  if (c?.held === true) return 'Outside shortlist · delayed by work limits';
  if (c?.pull === undefined) return 'Outside shortlist · no open PR';
  return 'Outside shortlist · lower in pick order';
}
export function orderEvidence(
  board: Board,
  worker: Worker,
  queue: Queue,
  reasons: ReadonlyMap<number, string>,
  conflicts: ReadonlySet<number>,
): OrderEvidence {
  const ranked = new Map(candidates(board, worker).map((c) => [c.issue.number, c]));
  const factors: Record<number, string> = {};
  let previous: Candidate | undefined;
  for (const item of queue.items) {
    const c = ranked.get(item.number);
    if (!c || queue.continuing?.includes(item.number) === true) continue;
    const why = previous
      ? `After #${String(previous.issue.number)} · ${comparePicks(previous, c, conflicts)[1]}`
      : 'First eligible candidate';
    factors[item.number] = `${why}. ${factorsFor(c, conflicts)}`;
    previous = c;
  }
  return { factors, bypassed: skipped(board, ranked, queue, reasons) };
}
