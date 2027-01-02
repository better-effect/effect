import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { messageOf } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { Log } from '@better-effect/zf-ports';
import type { TidyNote, TidyOutcome } from '@better-effect/zf-worktrees';
import { dailyDue } from './daily-checks.ts';

export interface ListPorts {
  readonly log: Log;
  readonly writeList: (text: string) => Op<void, StateError>;
  readonly listFile: string;
}
export interface ListMemory {
  readonly swept: boolean;
  listed: string | undefined;
  sayAt: number | undefined;
  readonly known: ReadonlyMap<string, TidyNote>;
}

export const PERSON: readonly TidyOutcome[] = Object.freeze([
  'kept-dirty',
  'kept-unpushed',
  'kept-not-owned',
]);

export function countOf(notes: readonly TidyNote[], outcome: TidyOutcome): number {
  return notes.filter((note) => note.outcome === outcome).length;
}

function listText(known: ReadonlyMap<string, TidyNote>): string {
  const rows = [...known.values()]
    .filter((note) => PERSON.includes(note.outcome))
    .toSorted((a, b) => (a.outcome + a.path).localeCompare(b.outcome + b.path));
  const head = `worktrees that only a person can decide on: ${String(rows.length)}`;
  return `${[head, ...rows.map((note) => `${note.outcome}\t${note.path}\t${note.why}`)].join('\n')}\n`;
}

export function needPersonOf(known: ReadonlyMap<string, TidyNote>): number {
  return [...known.values()].filter((note) => PERSON.includes(note.outcome)).length;
}

function sayLine(known: ReadonlyMap<string, TidyNote>, file: string): string {
  const notes = [...known.values()];
  const dirty = countOf(notes, 'kept-dirty');
  const unpushed = countOf(notes, 'kept-unpushed');
  const foreign = countOf(notes, 'kept-not-owned');
  return `contribute: ${String(needPersonOf(known))} worktrees hold work or an owner that only a person can decide on (${String(dirty)} with changes, ${String(unpushed)} with commits on no remote branch, ${String(foreign)} not owned by this runner). The list is in ${file}.`;
}

export function publish(ports: ListPorts, memory: ListMemory, now: number): Op<void, StateError> {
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
