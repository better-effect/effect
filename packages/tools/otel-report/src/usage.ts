import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { Harness } from './model.ts';
import type { LogRecord } from './otlp.ts';

export interface UsageEvent {
  readonly harness: Harness;
  readonly sessionID: string;
  readonly time: number;
  readonly model: string;
  readonly tokensIn: number;
  readonly tokensCached: number;
  readonly tokensOut: number;
  readonly cost: number;
}

export const usageOfRecord: (record: LogRecord) => UsageEvent | undefined = notImplemented;

export const usageOfLine: (line: unknown) => readonly UsageEvent[] = notImplemented;

export const usageEvents: (directory: string, since: number) => Op<readonly UsageEvent[]> =
  notImplemented;
