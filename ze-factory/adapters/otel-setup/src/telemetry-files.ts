import path from 'node:path';
import { causeOf } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { DAY_MS } from '@better-effect/zf-model';
import { FOLDER_SYSTEM } from './airlocks/telemetry-files.ts';
import type { FolderSystem, FoundFile } from './airlocks/telemetry-files.ts';

export { FOLDER_SYSTEM };

export const TELEMETRY_OLD_DAYS = 7;
const SHOWN_NAMES = 10;
const ROTATED = Object.freeze(
  /^(?:director-traces|logs|metrics|traces)-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})\.\d{3}-[a-z]+\.jsonl$/u,
);

export interface TelemetryFiles {
  readonly folder: string;
  readonly files: number;
  readonly bytes: number;
  readonly oldest: string;
  readonly names: readonly string[];
  readonly removed: number;
  readonly unremoved: number;
  readonly unread: number;
}
export interface TelemetryAsk {
  readonly folder: string;
  readonly now: number;
  readonly removeAfterDays: number;
}

export function rotatedAt(name: string): number | undefined {
  const found = ROTATED.exec(name);
  if (found === null) return undefined;
  const [, day = '', hour = '', minute = '', second = ''] = found;
  const at = Date.parse(`${day}T${hour}:${minute}:${second}Z`);
  return Number.isNaN(at) ? undefined : at;
}

function isOlder(file: FoundFile, ask: TelemetryAsk, days: number): boolean {
  const newest = Math.max(rotatedAt(file.name) ?? ask.now, file.changedAt);
  return ask.now - newest > days * DAY_MS;
}

function goesNow(ask: TelemetryAsk, file: FoundFile, system: FolderSystem): boolean {
  const { folder, removeAfterDays } = ask;
  if (removeAfterDays < TELEMETRY_OLD_DAYS || !isOlder(file, ask, removeAfterDays)) return false;
  const again = system.look(folder, file.name);
  return (
    again.kind === 'ok' && again.value !== undefined && isOlder(again.value, ask, removeAfterDays)
  );
}

export function telemetryFilesOf(
  ask: TelemetryAsk,
  system: FolderSystem = FOLDER_SYSTEM,
): TelemetryFiles | { readonly folder: string; readonly problem: string } | undefined {
  const { folder } = ask;
  if (!path.isAbsolute(folder)) return undefined;
  const names = system.names(folder);
  if (names.kind !== 'ok') return { folder, problem: errorMessage(causeOf(names)) };
  const looks = (names.value ?? [])
    .filter((name) => rotatedAt(name) !== undefined)
    .map((name) => system.look(folder, name));
  const unread = looks.filter((found) => found.kind !== 'ok').length;
  const old = looks
    .flatMap((found) => (found.kind === 'ok' && found.value !== undefined ? [found.value] : []))
    .filter((file) => isOlder(file, ask, TELEMETRY_OLD_DAYS))
    .toSorted((a, b) => (rotatedAt(a.name) ?? 0) - (rotatedAt(b.name) ?? 0));
  const [first] = old;
  if (first === undefined) {
    return unread === 0
      ? undefined
      : { folder, problem: `${String(unread)} telemetry files could not be read` };
  }
  const due = old.filter((file) => goesNow(ask, file, system));
  const removed = due.filter((file) => system.remove(folder, file.name).kind === 'ok').length;
  return {
    folder,
    files: old.length,
    bytes: old.reduce((sum, file) => sum + file.bytes, 0),
    oldest: new Date(rotatedAt(first.name) ?? 0).toISOString().slice(0, 10),
    names: old.slice(0, SHOWN_NAMES).map((file) => file.name),
    removed,
    unremoved: due.length - removed,
    unread,
  };
}
