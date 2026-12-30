import { isRecord, isString } from '@better-effect/kernel/guards';
import type { ReadPage } from './pages.ts';

export interface SentPass {
  readonly runId: string;
  readonly at: string;
  readonly pages: readonly string[];
}

export interface PolishStore {
  readonly version: 1;
  readonly sent: SentPass | undefined;
  readonly read: readonly ReadPage[];
}

const EMPTY: PolishStore = Object.freeze({ version: 1, sent: undefined, read: Object.freeze([]) });

function sentOf(value: unknown): SentPass | undefined {
  if (!isRecord(value)) return undefined;
  const { runId, at, pages } = value;
  if (!isString(runId) || !isString(at) || !Array.isArray(pages)) return undefined;
  return { runId, at, pages: pages.filter((page): page is string => isString(page)) };
}

function readOf(value: unknown): readonly ReadPage[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((each: unknown): readonly ReadPage[] => {
    if (!isRecord(each)) return [];
    const { page, at } = each;
    return isString(page) && isString(at) ? [{ page, at }] : [];
  });
}

export function storeOf(value: unknown): PolishStore {
  if (!isRecord(value) || value['version'] !== 1) return EMPTY;
  return { version: 1, sent: sentOf(value['sent']), read: readOf(value['read']) };
}
