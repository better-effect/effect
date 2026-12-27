import { notImplemented } from '@better-effect/kernel';
import type { FolderSystem } from './airlocks/telemetry-files.ts';

export const TELEMETRY_OLD_DAYS = 7;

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

export const rotatedAt: (name: string) => number | undefined = notImplemented;
export const telemetryFilesOf: (
  ask: TelemetryAsk,
  system?: FolderSystem,
) => TelemetryFiles | { readonly folder: string; readonly problem: string } | undefined =
  notImplemented;
