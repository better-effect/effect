import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { messageOf } from '@better-effect/zf-model';
import type { GitError, StateError } from '@better-effect/zf-model';
import type { Log, WorktreeEntry } from '@better-effect/zf-ports';
import { sliceFrom } from '@better-effect/zf-worktrees';
import type { TidyNote, TidyNoter, TidyOutcome } from '@better-effect/zf-worktrees';
import { dailyDue } from './daily-checks.ts';
import type { PruneCounts } from './housekeeping.ts';

export const CLEANUP_PASS_LIMIT = 25;
export const CLEANUP_LOW_DISK_FACTOR = 4;
export const CLEANUP_EVENT = 'worktree-cleanup';

export interface TidyInput {
  readonly slice: readonly string[];
  readonly skip: ReadonlySet<string>;
  readonly note: TidyNoter;
  readonly now: number;
}
export interface CleanupPorts {
  readonly log: Log;
  readonly entries: () => Op<readonly WorktreeEntry[], GitError>;
  readonly isCandidate: (entry: WorktreeEntry) => boolean;
  readonly tidy: (input: TidyInput) => Op<PruneCounts, StateError | GitError>;
  readonly writeList: (text: string) => Op<void, StateError>;
  readonly listFile: string;
}
export interface CleanupMemory {
  cursor: string | undefined;
  swept: boolean;
  listed: string | undefined;
  sayAt: number | undefined;
  readonly known: Map<string, TidyNote>;
}
export interface CleanupReport {
  readonly candidates: number;
  readonly examined: number;
  readonly removed: number;
  readonly removedWorktrees: number;
  readonly removedScratch: number;
  readonly keptDirty: number;
  readonly keptUnpushed: number;
  readonly keptNotOwned: number;
  readonly keptInUse: number;
  readonly keptUnread: number;
  readonly needPerson: number;
}

const PERSON: readonly TidyOutcome[] = Object.freeze([
  'kept-dirty',
  'kept-unpushed',
  'kept-not-owned',
]);

export function newCleanupMemory(): CleanupMemory {
  return {
    cursor: undefined,
    swept: false,
    listed: undefined,
    sayAt: undefined,
    known: new Map(),
  };
}

function countOf(notes: readonly TidyNote[], outcome: TidyOutcome): number {
  return notes.filter((note) => note.outcome === outcome).length;
}

function listText(known: ReadonlyMap<string, TidyNote>): string {
  const rows = [...known.values()]
    .filter((note) => PERSON.includes(note.outcome))
    .toSorted((a, b) => (a.outcome + a.path).localeCompare(b.outcome + b.path));
  const head = `worktrees that only a person can decide on: ${String(rows.length)}`;
  return `${[head, ...rows.map((note) => `${note.outcome}\t${note.path}\t${note.why}`)].join('\n')}\n`;
}

function needPersonOf(known: ReadonlyMap<string, TidyNote>): number {
  return [...known.values()].filter((note) => PERSON.includes(note.outcome)).length;
}

function sayLine(known: ReadonlyMap<string, TidyNote>, file: string): string {
  const notes = [...known.values()];
  const dirty = countOf(notes, 'kept-dirty');
  const unpushed = countOf(notes, 'kept-unpushed');
  const foreign = countOf(notes, 'kept-not-owned');
  return `contribute: ${String(needPersonOf(known))} worktrees hold work or an owner that only a person can decide on (${String(dirty)} with changes, ${String(unpushed)} with commits on no remote branch, ${String(foreign)} not owned by this runner). The list is in ${file}.`;
}

function settled(
  memory: CleanupMemory,
  slice: readonly string[],
  fresh: ReadonlyMap<string, TidyNote>,
): readonly TidyNote[] {
  const notes: TidyNote[] = [];
  for (const path of slice) {
    memory.known.delete(path);
    const note = fresh.get(path) ?? {
      path,
      name: path.slice(path.lastIndexOf('/') + 1),
      outcome: 'kept-in-use' as const,
      why: 'a live run or a recent worktree',
    };
    notes.push(note);
    if (note.outcome !== 'removed') memory.known.set(path, note);
  }
  return notes;
}

function publish(ports: CleanupPorts, memory: CleanupMemory, now: number): Op<void, StateError> {
  return op<{ errors: StateError }>('worktree-cleanup-publish')(async (task) => {
    const text = listText(memory.known);
    if (text !== memory.listed) {
      const wrote = await task.use(settle(ports.writeList(text)));
      if (wrote.kind === 'ok') memory.listed = text;
      else {
        ports.log.event({ event: 'worktree-list-failed', detail: { problem: messageOf(wrote) } });
      }
    }
    if (memory.swept && needPersonOf(memory.known) > 0 && dailyDue(memory.sayAt, now)) {
      memory.sayAt = now;
      ports.log.say(sayLine(memory.known, ports.listFile));
    }
  });
}

export function worktreeCleanupOf(
  ports: CleanupPorts,
  memory: CleanupMemory,
): (input: {
  readonly now: number;
  readonly limit: number;
}) => Op<CleanupReport, StateError | GitError> {
  return (input) =>
    op<{ errors: StateError | GitError }>('worktree-cleanup')(async (task) => {
      const entries = await task.use(ports.entries());
      const candidates = entries.filter(ports.isCandidate).map((entry) => entry.path);
      const present = new Set(candidates);
      for (const path of memory.known.keys()) if (!present.has(path)) memory.known.delete(path);
      const slice = sliceFrom(candidates, memory.cursor, input.limit);
      const chosen = new Set(slice.take);
      const fresh = new Map<string, TidyNote>();
      const counts = await task.use(
        ports.tidy({
          slice: slice.take,
          skip: new Set(candidates.filter((path) => !chosen.has(path))),
          note: (note) => fresh.set(note.path, note),
          now: input.now,
        }),
      );
      memory.cursor = slice.next;
      memory.swept ||= slice.wrapped;
      const notes = settled(memory, slice.take, fresh);
      await task.use(publish(ports, memory, input.now));
      const report: CleanupReport = {
        candidates: candidates.length,
        examined: slice.take.length,
        removed: counts.worktrees + counts.scratch,
        removedWorktrees: counts.worktrees,
        removedScratch: counts.scratch,
        keptDirty: countOf(notes, 'kept-dirty'),
        keptUnpushed: countOf(notes, 'kept-unpushed'),
        keptNotOwned: countOf(notes, 'kept-not-owned'),
        keptInUse: countOf(notes, 'kept-in-use'),
        keptUnread: countOf(notes, 'kept-unread'),
        needPerson: needPersonOf(memory.known),
      };
      ports.log.event({ event: CLEANUP_EVENT, detail: { ...report } });
      return report;
    });
}

export const NO_CLEANUP: CleanupReport = Object.freeze({
  candidates: 0,
  examined: 0,
  removed: 0,
  removedWorktrees: 0,
  removedScratch: 0,
  keptDirty: 0,
  keptUnpushed: 0,
  keptNotOwned: 0,
  keptInUse: 0,
  keptUnread: 0,
  needPerson: 0,
});
