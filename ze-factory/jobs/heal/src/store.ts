import { isRecord } from '@better-effect/kernel/guards';
import type { ReadEntries } from './hits.ts';
import type { IssueRecord } from './record.ts';

export interface Sent {
  readonly runId: string;
  readonly at: number;
  readonly weekly: boolean;
  readonly entries: ReadEntries;
}

export interface RecordEntry {
  readonly updatedAt: string;
  readonly pullUpdatedAt: string;
  readonly stage: string;
  readonly since: number | null;
  readonly label: string;
}
export interface HealStore {
  readonly records?: Readonly<Record<string, RecordEntry>>;
  readonly version: 1;
  readonly facts: Readonly<Record<string, IssueRecord>>;
  readonly sent: Sent | null;
  readonly read: ReadEntries;
  readonly loneRefs: readonly string[];
  readonly weeklyAt: number | null;
  readonly sessionAt: number | null;
}

export const EMPTY_STORE: HealStore = Object.freeze({
  version: 1,
  facts: Object.freeze({}),
  sent: null,
  read: Object.freeze({}),
  loneRefs: Object.freeze([]),
  weeklyAt: null,
  sessionAt: null,
});

const isTexts = (value: unknown): boolean =>
  Array.isArray(value) && value.every((each) => typeof each === 'string');

const isEntry = (value: unknown): boolean =>
  isRecord(value) && typeof value['step'] === 'number' && typeof value['seenAt'] === 'number';

const allAre = (value: unknown, is: (each: unknown) => boolean): boolean =>
  isRecord(value) && Object.values(value).every(is);

const isFacts = (value: unknown): boolean =>
  isRecord(value) &&
  typeof value['number'] === 'number' &&
  [value['updatedAt'], value['newestAt'], value['askedAt']].every(
    (each) => typeof each === 'string',
  ) &&
  (value['claim'] === null || isRecord(value['claim'])) &&
  Array.isArray(value['runs']) &&
  isTexts(value['releases']) &&
  isTexts(value['markers']) &&
  isTexts(value['claimStages']) &&
  isTexts(value['loops']);

const isSent = (value: unknown): boolean =>
  value === null ||
  (isRecord(value) &&
    typeof value['runId'] === 'string' &&
    typeof value['at'] === 'number' &&
    allAre(value['entries'], isEntry));

function isStore(value: unknown): value is HealStore {
  return (
    isRecord(value) &&
    value['version'] === 1 &&
    allAre(value['facts'], isFacts) &&
    allAre(value['read'], isEntry) &&
    isSent(value['sent']) &&
    isTexts(value['loneRefs']) &&
    (value['sessionAt'] === null || typeof value['sessionAt'] === 'number')
  );
}

export function storeOf(value: unknown): HealStore {
  return isStore(value) ? value : EMPTY_STORE;
}
