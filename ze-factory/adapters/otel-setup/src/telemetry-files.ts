import { notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { SetupError } from '@better-effect/zf-harness-contract/otel';

export const TELEMETRY_OLD_DAYS = 7;

export interface FoundFile {
  readonly name: string;
  readonly bytes: number;
  readonly changedAt: number;
}
export interface FolderSystem {
  readonly names: (folder: string) => SyncResult<readonly string[] | undefined, SetupError>;
  readonly look: (folder: string, name: string) => SyncResult<FoundFile | undefined, SetupError>;
  readonly remove: (folder: string, name: string) => SyncResult<void, SetupError>;
}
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

export const FOLDER_SYSTEM: FolderSystem = Object.freeze({
  names: notImplemented,
  look: notImplemented,
  remove: notImplemented,
});

export const rotatedAt: (name: string) => number | undefined = notImplemented;
export const telemetryFilesOf: (
  ask: TelemetryAsk,
  system?: FolderSystem,
) => TelemetryFiles | { readonly folder: string; readonly problem: string } | undefined =
  notImplemented;
