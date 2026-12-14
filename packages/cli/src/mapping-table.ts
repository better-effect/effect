import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { MappingRow } from './report.ts';
import type { GeneratedNameRow } from './report-sites.ts';

export const MAPPINGS_HASH_UNAVAILABLE = 'unavailable';

export interface MappingTable {
  readonly hash: string;
  readonly rows: ReadonlyMap<string, MappingRow>;
}

export const loadMappingTable: () => Op<MappingTable> = notImplemented;

export const loadMessageKeyWins: () => Op<ReadonlySet<string>> = notImplemented;

export const loadGeneratedNames: () => Op<readonly GeneratedNameRow[]> = notImplemented;

export const loadMessageKeys: () => Op<ReadonlyMap<string, string>> = notImplemented;
