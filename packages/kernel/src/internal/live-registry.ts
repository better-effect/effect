import { settleSync } from '../settle-sync.ts';
import type { LiveHandle, LiveRecord, LiveState } from './live-registry-types.ts';

interface LiveEntry extends LiveHandle {
  readonly parent: number | undefined;
  readonly parentName: string | undefined;
  readonly startedAt: number;
  readonly signal: AbortSignal;
  pending: number;
  ended: boolean;
}

interface Tracker {
  readonly entries: Map<number, LiveEntry>;
  next: number;
}

// eslint-disable-next-line local/no-module-state -- development builds only: the calls that run now; only op.ts writes, and readers get frozen copies (DL-183)
const tracker: Tracker = { entries: new Map<number, LiveEntry>(), next: 1 };

function entryOf(live: LiveHandle | undefined): LiveEntry | undefined {
  return live === undefined ? undefined : tracker.entries.get(live.id);
}

function abortOf(signal: AbortSignal): { readonly aborted: boolean; readonly reason: unknown } {
  const aborted = settleSync(() => signal.aborted);
  if (aborted.kind === 'defect' || !aborted.value) return { aborted: false, reason: undefined };
  const reason = settleSync((): unknown => signal.reason);
  return { aborted: true, reason: reason.kind === 'ok' ? reason.value : undefined };
}

function stateOf(entry: LiveEntry, aborted: boolean): LiveState {
  if (aborted || entry.ended) return 'settling';
  return entry.pending > 0 ? 'waiting' : 'running';
}

function recordOf(entry: LiveEntry): LiveRecord {
  const { id, name, parent, parentName, startedAt, signal } = entry;
  const { aborted, reason } = abortOf(signal);
  const state = stateOf(entry, aborted);
  return Object.freeze({ id, name, parent, parentName, startedAt, state, abortReason: reason });
}

export function enter(
  name: string,
  parent: LiveHandle | undefined,
  signal: AbortSignal,
): LiveHandle {
  const id = tracker.next;
  tracker.next += 1;
  tracker.entries.set(id, {
    id,
    name,
    parent: parent?.id,
    parentName: parent?.name,
    startedAt: performance.timeOrigin + performance.now(),
    signal,
    pending: 0,
    ended: false,
  });
  return Object.freeze({ id, name });
}

export function waitStart(live: LiveHandle | undefined): void {
  const entry = entryOf(live);
  if (entry !== undefined) entry.pending += 1;
}

export function waitEnd(live: LiveHandle | undefined): void {
  const entry = entryOf(live);
  if (entry !== undefined) entry.pending -= 1;
}

export function bodyEnded(live: LiveHandle | undefined): void {
  const entry = entryOf(live);
  if (entry !== undefined) entry.ended = true;
}

export function leave(live: LiveHandle | undefined): void {
  if (live !== undefined) tracker.entries.delete(live.id);
}

export function liveRecords(): readonly LiveRecord[] {
  return Object.freeze([...tracker.entries.values()].map(recordOf));
}
