import type { Result } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { MigrationGuideError } from './migration-guide-error.ts';

export interface GuideMappingEntry {
  readonly key: string;
  readonly module: string;
  readonly member: string;
  readonly target: string;
  readonly outcome: string;
  readonly confidence: string;
  readonly group: string;
  readonly anchor: string;
  readonly deviations: readonly string[];
}

export interface GuideCatalogueRow {
  readonly id: string;
  readonly kind: string;
  readonly severity: 'error' | 'warn';
  readonly presets: readonly string[];
  readonly status: 'built' | 'backlog';
  readonly messages: Readonly<Record<string, { readonly what: string; readonly fix: string }>>;
}

export interface GuideDeviation {
  readonly id: string;
  readonly effectDefault: string;
  readonly ourDefault: string;
  readonly migration: string;
}

export interface GuideInput {
  readonly mapping: readonly GuideMappingEntry[];
  readonly catalogue: readonly GuideCatalogueRow[];
  readonly deviations: readonly GuideDeviation[];
}

export interface GuideSources {
  readonly mapping: string;
  readonly catalogue: string;
  readonly deviations: string;
}

export const parseDeviations: (markdown: string) => readonly GuideDeviation[] = notImplemented;

export const loadInput: (
  root: string,
  sources: GuideSources,
) => Promise<Result<GuideInput, MigrationGuideError>> = notImplemented;
