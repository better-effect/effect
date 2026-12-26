import type { Result } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { ExportMigrationError } from './export-migration-error.ts';

export interface ExportRow {
  readonly name: string;
  readonly kinds: readonly string[];
  readonly disposition: string;
  readonly instead: string;
  readonly note: string;
}

export interface ModuleDoc {
  readonly id: string;
  readonly bundle: string;
  readonly declared: number;
  readonly listed: number;
  readonly purpose: string;
  readonly moduleDisposition: string;
  readonly rows: readonly ExportRow[];
  readonly rest: string;
}

export interface Group {
  readonly title: string;
  readonly lead: string;
  readonly dispositions: readonly string[];
}

export interface GuideLink {
  readonly key: string;
  readonly anchor: string;
  readonly outcome: string;
  readonly confidence: string;
}

export const splitRow: (line: string) => readonly string[] = notImplemented;

export const parseBundle: (
  bundle: string,
  text: string,
) => Result<readonly ModuleDoc[], ExportMigrationError> = notImplemented;

export const idsIn: (text: string) => readonly string[] = notImplemented;
