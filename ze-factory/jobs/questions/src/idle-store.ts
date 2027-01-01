import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import type { IdleFacts } from './idle-items.ts';
import type { Drops } from './dropped-runs.ts';

export interface KeptIdle {
  readonly key: string;
  readonly blockers: readonly number[];
  readonly facts: IdleFacts | null;
}
export type IdleStore = Readonly<Record<string, KeptIdle>>;
function time(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 8.64e15;
}
function validDrops(v: unknown): v is Drops {
  return (
    isRecord(v) &&
    time(v['since']) &&
    Number.isSafeInteger(v['count']) &&
    ['blocked', 'stopped'].some((s) => s === v['reason'])
  );
}
function validFacts(v: unknown): v is IdleFacts {
  if (!isRecord(v)) return false;
  const { since, why, held, drops } = v;
  return (
    time(since) &&
    isString(why) &&
    !/[\r\n]/u.test(why) &&
    typeof held === 'boolean' &&
    (drops === undefined || validDrops(drops))
  );
}
function isStore(value: unknown): value is { readonly idle: Record<string, unknown> } {
  return isRecord(value) && value['version'] === 1 && isRecord(value['idle']);
}
export function idleStoreOf(value: unknown): IdleStore {
  const store: Record<string, KeptIdle> = {};
  if (!isStore(value)) return store;
  for (const [id, row] of Object.entries(value.idle)) {
    if (!isRecord(row)) continue;
    const { key, blockers, facts } = row;
    if (
      !isString(key) ||
      !isArray(blockers) ||
      !blockers.every((n): n is number => Number.isSafeInteger(n))
    )
      continue;
    if (facts === null || validFacts(facts)) store[id] = { key, blockers, facts };
  }
  return store;
}
