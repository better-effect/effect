import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { messageOf } from '@better-effect/zf-model';
import type { GitError, StateError } from '@better-effect/zf-model';
import type { Log } from '@better-effect/zf-ports';
import type { CleanupMemory, CleanupReport } from './worktree-cleanup.ts';

export interface CleanupPlace {
  readonly cursor: string | undefined;
  readonly rest?: readonly string[] | undefined;
}

export interface PlacePorts {
  readonly log: Log;
  readonly read: () => Op<string | undefined, StateError>;
  readonly write: (text: string) => Op<void, StateError>;
}

type CleanupStep = (input: {
  readonly now: number;
  readonly limit: number;
}) => Op<CleanupReport, StateError | GitError>;

export function placeText({ cursor, rest }: CleanupPlace): string {
  return `${JSON.stringify({ cursor, rest })}\n`;
}

function placeOf({ cursor, rest }: CleanupMemory): string {
  return placeText({ cursor, rest: rest?.paths });
}

function restOf(value: unknown): CleanupPlace['rest'] {
  if (!Array.isArray(value)) return undefined;
  const paths = value.filter(isString);
  return paths.length === value.length && paths.length > 0 ? [...new Set(paths)] : undefined;
}

export function parsePlace(text: string): CleanupPlace | undefined {
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { cursor, rest } = parsed.value;
  return isString(cursor) ? { cursor, rest: restOf(rest) } : undefined;
}

function loadPlace(ports: PlacePorts, memory: CleanupMemory): Op<void> {
  return op('cleanup-place-load')(async (task) => {
    memory.placeRead = true;
    const read = await task.use(settle(ports.read()));
    if (read.kind === 'ok' && read.value === undefined) return;
    const place = read.kind === 'ok' ? parsePlace(read.value ?? '') : undefined;
    if (place === undefined) {
      const problem = read.kind === 'ok' ? 'the file holds no place' : messageOf(read);
      ports.log.event({ event: 'cleanup-place-unread', detail: { problem } });
      return;
    }
    memory.cursor = place.cursor;
    memory.rest = place.rest === undefined ? undefined : { paths: place.rest, wrapped: false };
    memory.beganInside = true;
  });
}

function savePlace(ports: PlacePorts, text: string): Op<void> {
  return op('cleanup-place-save')(async (task) => {
    const wrote = await task.use(settle(ports.write(text)));
    if (wrote.kind === 'ok') return;
    ports.log.event({
      event: 'cleanup-place-not-saved',
      detail: { problem: messageOf(wrote) },
    });
  });
}

export function keepingPlace(
  ports: PlacePorts,
  memory: CleanupMemory,
  step: CleanupStep,
): CleanupStep {
  return (input) =>
    op<{ errors: StateError | GitError }>('cleanup-keeping-place')(async (task) => {
      if (memory.cursor === undefined && memory.placeRead !== true)
        await task.use(loadPlace(ports, memory));
      const before = placeOf(memory);
      const report = await task.use(step(input));
      const after = placeOf(memory);
      if (after !== before) await task.use(savePlace(ports, after));
      return report;
    });
}
