import type { BoardIssue } from '@better-effect/zf-model';
import type { WaitFacts } from './waits.ts';
import type { QueueNotice } from './queue-body.ts';
import type { QuestionsStore } from './store.ts';
import type { ModelStore } from './model-store.ts';
import { itemKeyOf } from './model-items.ts';
import type { FoundItem } from './model-items.ts';
const ITEMS_PER_PASS = 10;
const TRIES_MAX = 3;
function numberOf(key: string): number {
  return Number(key.split(':')[1]);
}
function remaining<T>(
  data: Readonly<Record<string, T>> | undefined,
  open: ReadonlySet<number>,
): Record<string, T> {
  return Object.fromEntries(Object.entries(data ?? {}).filter(([key]) => open.has(numberOf(key))));
}
function ownOf(read: Record<string, string>, waits: readonly WaitFacts[]): void {
  for (const wait of waits) {
    const span = read[itemKeyOf('own', wait.number)];
    if (span === undefined) continue;
    const [start, end] = span.split(':').map(Number);
    if (start === undefined || end === undefined) continue;
    for (const question of wait.model?.questions ?? []) {
      const at = Date.parse(question.at);
      if (at >= start && at <= end) read[itemKeyOf('own', wait.number, question)] = question.at;
    }
  }
}
export function afterModelPass(
  store: QuestionsStore,
  completed: boolean,
  waits: readonly WaitFacts[],
  issues: readonly BoardIssue[],
): QuestionsStore {
  const { sent, read: previous, tries: failed, stuck: held, ...base } = store;
  if ([sent, previous, failed, held].every((v) => v === undefined)) return base;
  const open = new Set(issues.map((i) => i.number));
  const read = remaining(previous, open);
  const tries = new Map(Object.entries(remaining(failed, open)));
  const stuck = new Map(Object.entries(remaining(held, open)));
  if (sent !== undefined) {
    for (const [key, hash] of Object.entries(remaining(sent.items, open))) {
      read[itemKeyOf('own', numberOf(key))] = `${String(sent.startedAt)}:${String(sent.endsAt)}`;
      const prior = tries.get(key);
      const count = prior?.hash === hash ? prior.count + 1 : 1;
      if (completed) {
        read[key] = hash;
        tries.delete(key);
        stuck.delete(key);
      } else if (count >= TRIES_MAX) {
        stuck.set(key, hash);
        tries.delete(key);
      } else {
        stuck.delete(key);
        tries.set(key, { hash, count });
      }
    }
  }
  ownOf(read, waits);
  return { ...base, read, tries: Object.fromEntries(tries), stuck: Object.fromEntries(stuck) };
}
export function stuckNotice(
  store: ModelStore,
  repository: string,
  eligible: readonly FoundItem[],
): readonly QueueNotice[] {
  const lines = eligible
    .filter((item) => item.kind !== 'cause' && store.stuck?.[item.key] === item.hash)
    .map(({ key }) => {
      const n = String(numberOf(key));
      return `- [#${n}](https://github.com/${repository}/issues/${n}) ${key}`;
    });
  return lines.length === 0 ? [] : [{ heading: 'A model could not finish this', lines }];
}
export function modelWorkOf(items: readonly FoundItem[], store: ModelStore): readonly FoundItem[] {
  const count = (i: FoundItem): number => {
    const attempt = store.tries?.[i.key];
    return attempt?.hash === i.hash ? attempt.count : 0;
  };
  const fresh = items.filter((i) => count(i) === 0);
  return fresh.length > 0
    ? fresh.slice(0, ITEMS_PER_PASS)
    : items.toSorted((a, b) => count(a) - count(b)).slice(0, 1);
}
