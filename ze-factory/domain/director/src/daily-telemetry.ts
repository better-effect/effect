import { notImplemented } from '@better-effect/kernel';
import type { Log } from '@better-effect/zf-ports';

export interface OldTelemetry {
  readonly folder: string;
  readonly files: number;
  readonly bytes: number;
  readonly oldest: string;
  readonly names: readonly string[];
  readonly removed: number;
  readonly unremoved: number;
  readonly unread: number;
}
export interface UnreadTelemetry {
  readonly folder: string;
  readonly problem: string;
}

export const logTelemetryFiles: (
  log: Log,
  found: OldTelemetry | UnreadTelemetry | undefined,
) => void = notImplemented;
