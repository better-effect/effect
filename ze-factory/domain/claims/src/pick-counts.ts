import { candidates, stateOf } from '@better-effect/tools-pick';
import type { Board, PickTrace, Worker } from '@better-effect/tools-pick';
import type { JSONValue, SkipCode, SlotRecord } from '@better-effect/zf-model';
import type { CandidatePorts } from './candidate-ports.ts';

export const IDLE_REASON_LIMIT = 8;

export interface ListTrace {
  readonly trace: PickTrace;
  readonly skipped: ReadonlyMap<number, string>;
}

export function listTrace(): ListTrace {
  const skipped = new Map<number, string>();
  return {
    skipped,
    trace: {
      skip: (issue, reason) => {
        skipped.set(issue, reason);
      },
      conflict: () => undefined,
    },
  };
}

function takes(worker: Worker, state: string): boolean {
  return worker.states.some((wanted) => wanted === state || wanted.startsWith(`${state}:`));
}

function countBy(keys: readonly string[]): Readonly<Record<string, number>> {
  const counts = new Map<string, number>();
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  return Object.fromEntries([...counts].toSorted(([a], [b]) => a.localeCompare(b)));
}

function groupsOf(board: Board, workers: readonly Worker[]): readonly JSONValue[] {
  const groups = new Map<string, { readonly worker: Worker; readonly slots: number }>();
  for (const worker of workers) {
    const key = `${worker.vendor} ${worker.states.join(',')}`;
    groups.set(key, { worker, slots: (groups.get(key)?.slots ?? 0) + 1 });
  }
  return [...groups.values()].map(({ worker, slots }) => ({
    slots,
    stages: worker.states.join(','),
    listed: candidates(board, worker).length,
  }));
}

export function boardCounts(
  board: Board,
  workers: readonly Worker[],
): Readonly<Record<string, JSONValue>> {
  const open = board.issues.flatMap((issue) => stateOf(issue) ?? []);
  const listed = candidates(board, undefined).map((candidate) => candidate.state);
  return { open: countBy(open), listed: countBy(listed), groups: groupsOf(board, workers) };
}

function topReasons(
  board: Board,
  worker: Worker,
  skipped: ReadonlyMap<number, string>,
): {
  readonly open: number;
  readonly top: readonly (readonly [string, number])[];
  readonly more: number;
} {
  const mine = new Set(
    board.issues
      .filter((issue) => takes(worker, stateOf(issue) ?? ''))
      .map((issue) => issue.number),
  );
  const counts = new Map<string, number>();
  for (const [issue, reason] of skipped) {
    if (mine.has(issue)) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  const ranked = [...counts].toSorted(([a, left], [b, right]) =>
    left === right ? a.localeCompare(b) : right - left,
  );
  const top = ranked.slice(0, IDLE_REASON_LIMIT);
  return { open: mine.size, top, more: ranked.length - top.length };
}

export function slotIdleEvent(
  ports: CandidatePorts,
  input: {
    readonly slot: SlotRecord;
    readonly worker: Worker;
    readonly board: Board;
    readonly skipped: ReadonlyMap<number, string>;
    readonly lines: number;
    readonly walk: ReadonlyMap<SkipCode, number> | undefined;
  },
): void {
  const { open, top, more } = topReasons(input.board, input.worker, input.skipped);
  ports.log.event({
    slot: input.slot.slot,
    event: 'slot-idle',
    detail: {
      stages: input.worker.states.join(','),
      open,
      lines: input.lines,
      reasons: Object.fromEntries(top),
      more,
      walk: Object.fromEntries(input.walk ?? []),
    },
  });
}
