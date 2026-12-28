import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { messageOf, valueOp } from '@better-effect/zf-model';
import type { GitError, StateError } from '@better-effect/zf-model';
import type { Log, WorktreeEntry } from '@better-effect/zf-ports';
import { boundOf, sliceFrom } from '@better-effect/zf-worktrees';
import type {
  TidyBound,
  TidyNote,
  TidyNoter,
  TidyOutcome,
  TidySlice,
} from '@better-effect/zf-worktrees';
import { noteOrUnjudged } from './worktree-tidy.ts';
import { cleanupCausesOf } from './cleanup-causes.ts';
import { dailyDue } from './daily-checks.ts';
import { CLEANUP_KEPT_RECHECK_MS } from './housekeeping.ts';
import type { PruneCounts } from './housekeeping.ts';

export const CLEANUP_PASS_LIMIT = 50;
export const CLEANUP_LOW_DISK_FACTOR = 4;
export const CLEANUP_EVENT = 'worktree-cleanup';

export interface TidyInput {
  readonly slice: readonly string[];
  readonly entries: readonly WorktreeEntry[];
  readonly skip: ReadonlySet<string>;
  readonly note: TidyNoter;
  readonly now: number;
  readonly bound?: TidyBound;
}
export interface CleanupBound {
  readonly passMs: number;
  readonly now: () => number;
  readonly recent: (paths: readonly string[], now: number) => Op<ReadonlySet<string>>;
}
export interface CleanupPorts {
  readonly log: Log;
  readonly entries: () => Op<readonly WorktreeEntry[], GitError>;
  readonly isCandidate: (entry: WorktreeEntry) => boolean;
  readonly tidy: (input: TidyInput) => Op<PruneCounts, StateError | GitError>;
  readonly writeList: (text: string) => Op<void, StateError>;
  readonly listFile: string;
  readonly admins: () => Op<ReadonlyMap<string, string>, GitError>;
  readonly foreign: (admin: string) => Op<string | undefined, StateError>;
  readonly fingerprint: (entry: WorktreeEntry, admin: string) => Op<string | undefined>;
  readonly live: () => ReadonlySet<string>;
  readonly bound?: CleanupBound;
}
export interface KeptStamp {
  readonly print: string;
  readonly at: number;
}
interface Rest {
  readonly paths: readonly string[];
  readonly wrapped: boolean;
}
export interface CleanupMemory {
  rest?: Rest | undefined;
  cursor: string | undefined;
  swept: boolean;
  listed: string | undefined;
  sayAt: number | undefined;
  readonly known: Map<string, TidyNote>;
  readonly stamps: Map<string, KeptStamp>;
}
export interface CleanupReport {
  readonly candidates: number;
  readonly examined: number;
  readonly removed: number;
  readonly removedWorktrees: number;
  readonly removedScratch: number;
  readonly removedMerged: number;
  readonly keptDirty: number;
  readonly keptUnpushed: number;
  readonly keptNotOwned: number;
  readonly keptInUse: number;
  readonly keptUnread: number;
  readonly keptRecent: number;
  readonly keptChanges: number;
  readonly notJudged: number;
  readonly waiting: number;
  readonly needPerson: number;
  readonly remembered: number;
  readonly live: number;
}

const PERSON: readonly TidyOutcome[] = Object.freeze([
  'kept-dirty',
  'kept-unpushed',
  'kept-not-owned',
]);

const REMEMBERED: readonly TidyOutcome[] = Object.freeze([...PERSON, 'kept-changes']);

const NONE_REMOVED: PruneCounts = Object.freeze({ worktrees: 0, scratch: 0 });

interface Plan {
  readonly candidates: readonly string[];
  readonly foreign: number;
  readonly due: readonly string[];
  readonly remembered: number;
  readonly live: number;
  readonly recent: number;
  readonly prints: ReadonlyMap<string, string>;
}

export function newCleanupMemory(): CleanupMemory {
  return {
    cursor: undefined,
    swept: false,
    listed: undefined,
    sayAt: undefined,
    known: new Map(),
    stamps: new Map(),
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
  plan: Plan,
  input: {
    readonly slice: readonly string[];
    readonly fresh: ReadonlyMap<string, TidyNote>;
    readonly now: number;
  },
): readonly TidyNote[] {
  const notes: TidyNote[] = [];
  for (const path of input.slice) {
    memory.known.delete(path);
    memory.stamps.delete(path);
    const note = noteOrUnjudged(input.fresh, path);
    notes.push(note);
    if (note.outcome !== 'removed') memory.known.set(path, note);
    const print = plan.prints.get(path);
    if (print !== undefined && REMEMBERED.includes(note.outcome)) {
      memory.stamps.set(path, { print, at: input.now });
    }
  }
  return notes;
}

function printsOf(
  ports: CleanupPorts,
  entries: readonly WorktreeEntry[],
  admins: ReadonlyMap<string, string>,
): Op<ReadonlyMap<string, string>> {
  return op('worktree-cleanup-prints')(async (task) => {
    const prints = new Map<string, string>();
    for (const entry of entries) {
      const admin = admins.get(entry.path);
      if (admin === undefined) continue;
      const read = await task.use(settle(ports.fingerprint(entry, admin)));
      if (read.kind === 'ok' && read.value !== undefined) prints.set(entry.path, read.value);
    }
    return prints;
  });
}

function foreignNotes(
  ports: CleanupPorts,
  entries: readonly WorktreeEntry[],
  admins: ReadonlyMap<string, string>,
): Op<ReadonlyMap<string, TidyNote>> {
  return op('worktree-cleanup-foreign')(async (task) => {
    const notes = new Map<string, TidyNote>();
    for (const { path } of entries) {
      const admin = admins.get(path);
      if (admin === undefined) continue;
      const read = await task.use(settle(ports.foreign(admin)));
      if (read.kind !== 'ok' || read.value === undefined) continue;
      notes.set(path, {
        path,
        name: path.slice(path.lastIndexOf('/') + 1),
        outcome: 'kept-not-owned',
        why: read.value,
      });
    }
    return notes;
  });
}

function stillKept(stamp: KeptStamp | undefined, print: string | undefined, now: number): boolean {
  return (
    stamp !== undefined &&
    print !== undefined &&
    stamp.print === print &&
    now >= stamp.at &&
    now - stamp.at < CLEANUP_KEPT_RECHECK_MS
  );
}

function recentOf(
  ports: CleanupPorts,
  open: readonly WorktreeEntry[],
  now: number,
): Op<ReadonlySet<string>> {
  const { bound } = ports;
  if (bound === undefined) return valueOp(new Set<string>());
  return bound.recent(
    open.map((entry) => entry.path),
    now,
  );
}

function nextSlice(memory: CleanupMemory, due: readonly string[], limit: number): TidySlice {
  const { rest } = memory;
  memory.rest = undefined;
  const take = rest?.paths.filter((path) => due.includes(path)) ?? [];
  return rest === undefined || take.length === 0
    ? sliceFrom(due, memory.cursor, limit)
    : { take: take.slice(0, limit), next: memory.cursor, wrapped: rest.wrapped };
}

function passBound(ports: CleanupPorts, limit: number): { readonly bound?: TidyBound } {
  const { bound } = ports;
  if (bound === undefined) return {};
  const passMs = bound.passMs * (limit / CLEANUP_PASS_LIMIT);
  return { bound: boundOf(bound.now() + passMs, bound.now) };
}

function lookedAt(
  memory: CleanupMemory,
  slice: TidySlice,
  bound: TidyBound | undefined,
): readonly string[] {
  const skipped = bound?.skipped() ?? new Set<string>();
  const paths = slice.take.filter((path) => skipped.has(path));
  if (paths.length > 0) memory.rest = { paths, wrapped: slice.wrapped };
  return slice.take.filter((path) => !skipped.has(path));
}

function planOf(
  ports: CleanupPorts,
  memory: CleanupMemory,
  input: {
    readonly entries: readonly WorktreeEntry[];
    readonly admins: ReadonlyMap<string, string>;
    readonly now: number;
  },
): Op<Plan> {
  return op('worktree-cleanup-plan')(async (task) => {
    const found = input.entries.filter(ports.isCandidate);
    const candidates = found.map((entry) => entry.path);
    const present = new Set(candidates);
    for (const path of [...memory.known.keys(), ...memory.stamps.keys()]) {
      if (!present.has(path)) {
        memory.known.delete(path);
        memory.stamps.delete(path);
      }
    }
    const live = ports.live();
    const calm = found.filter((entry) => !live.has(entry.path));
    const foreign = await task.use(foreignNotes(ports, calm, input.admins));
    for (const [path, note] of foreign) memory.known.set(path, note);
    const idle = calm.filter((entry) => !foreign.has(entry.path));
    for (const entry of found) {
      if (live.has(entry.path)) {
        memory.known.delete(entry.path);
        memory.stamps.delete(entry.path);
      }
    }
    const prints = new Map(
      await task.use(
        printsOf(
          ports,
          idle.filter((entry) => memory.stamps.has(entry.path)),
          input.admins,
        ),
      ),
    );
    const open = idle.filter(
      (entry) => !stillKept(memory.stamps.get(entry.path), prints.get(entry.path), input.now),
    );
    const recent = await task.use(recentOf(ports, open, input.now));
    for (const path of recent) {
      memory.known.delete(path);
      memory.stamps.delete(path);
    }
    const due = open.filter((entry) => !recent.has(entry.path));
    return {
      candidates,
      foreign: foreign.size,
      due: due.map((entry) => entry.path),
      remembered: idle.length - open.length,
      recent: recent.size,
      live: found.length - calm.length,
      prints,
    };
  });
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

function withPrints(
  ports: CleanupPorts,
  input: {
    readonly entries: readonly WorktreeEntry[];
    readonly admins: ReadonlyMap<string, string>;
    readonly plan: Plan;
  },
): Op<Plan> {
  const { entries, admins, plan } = input;
  return op('worktree-cleanup-slice-prints')(async (task) => {
    const missing = entries.filter((entry) => !plan.prints.has(entry.path));
    const more = await task.use(printsOf(ports, missing, admins));
    return { ...plan, prints: new Map([...plan.prints, ...more]) };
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
      const limited = passBound(ports, input.limit);
      const entries = await task.use(ports.entries());
      const listed = await task.use(settle(ports.admins()));
      const admins = listed.kind === 'ok' ? listed.value : new Map<string, string>();
      const first = await task.use(planOf(ports, memory, { entries, admins, now: input.now }));
      const slice = nextSlice(memory, first.due, input.limit);
      const chosen = new Set(slice.take);
      const taken = entries.filter((entry) => chosen.has(entry.path));
      const plan = await task.use(withPrints(ports, { entries: taken, admins, plan: first }));
      const fresh = new Map<string, TidyNote>();
      const counts =
        slice.take.length === 0
          ? NONE_REMOVED
          : await task.use(
              ports.tidy({
                slice: slice.take,
                entries: taken,
                skip: new Set(plan.candidates.filter((path) => !chosen.has(path))),
                note: (note) => fresh.set(note.path, note),
                now: input.now,
                ...limited,
              }),
            );
      memory.cursor = slice.next;
      const looked = lookedAt(memory, slice, limited.bound);
      const isWhole = looked.length === slice.take.length;
      memory.swept ||= (isWhole && slice.wrapped) || plan.due.length === 0;
      const notes = settled(memory, plan, { slice: looked, fresh, now: input.now });
      await task.use(publish(ports, memory, input.now));
      const report: CleanupReport = {
        candidates: plan.candidates.length,
        examined: looked.length,
        removed: counts.worktrees + counts.scratch,
        removedWorktrees: counts.worktrees,
        removedScratch: counts.scratch,
        removedMerged: notes.filter((note) => note.outcome === 'removed' && note.merged === true)
          .length,
        keptDirty: countOf(notes, 'kept-dirty'),
        keptUnpushed: countOf(notes, 'kept-unpushed'),
        keptNotOwned: plan.foreign + countOf(notes, 'kept-not-owned'),
        keptInUse: countOf(notes, 'kept-in-use'),
        keptUnread: countOf(notes, 'kept-unread'),
        keptRecent: plan.recent + countOf(notes, 'kept-recent'),
        keptChanges: countOf(notes, 'kept-changes'),
        notJudged: countOf(notes, 'not-judged'),
        waiting: plan.due.length - looked.length,
        needPerson: needPersonOf(memory.known),
        remembered: plan.remembered,
        live: plan.live,
      };
      const causes = cleanupCausesOf(memory.known, report);
      ports.log.event({ event: CLEANUP_EVENT, detail: { ...report, causes } });
      return report;
    });
}

export const NO_CLEANUP: CleanupReport = Object.freeze({
  candidates: 0,
  examined: 0,
  removed: 0,
  removedWorktrees: 0,
  removedScratch: 0,
  removedMerged: 0,
  keptDirty: 0,
  keptUnpushed: 0,
  keptNotOwned: 0,
  keptInUse: 0,
  keptUnread: 0,
  keptRecent: 0,
  keptChanges: 0,
  notJudged: 0,
  waiting: 0,
  needPerson: 0,
  remembered: 0,
  live: 0,
});
