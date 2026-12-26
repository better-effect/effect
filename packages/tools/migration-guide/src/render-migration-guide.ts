import type { Result } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { MigrationGuideError } from './migration-guide-error.ts';
import type { GuideInput } from './render-guide-input.ts';

export { parseDeviations } from './render-guide-input.ts';
export type {
  GuideCatalogueRow,
  GuideDeviation,
  GuideInput,
  GuideMappingEntry,
} from './render-guide-input.ts';

export interface GuideOutput {
  readonly markdownBlocks: Record<string, string>;
  readonly llms: string;
}

export interface GuideFiles {
  readonly markdown: string;
  readonly llms: string;
  readonly input: GuideInput;
}

export interface DriftFinding {
  readonly file: 'markdown' | 'llms';
  readonly block: string;
  readonly kind: 'drift' | 'missing-anchor' | 'stale-fix';
  readonly message: string;
}

export const GENERATED_BLOCKS: readonly string[] = Object.freeze([
  'naming',
  'rules',
  'deviations',
  'retired',
]);
export const RETIRED_NAMES: readonly string[] = Object.freeze(['runOrThrow', 'fromPromise']);

export const renderGuide: (input: GuideInput) => Result<GuideOutput, MigrationGuideError> =
  notImplemented;

export const slugify: (heading: string) => string = notImplemented;

export const checkDrift: (
  files: GuideFiles,
) => Result<readonly DriftFinding[], MigrationGuideError> = notImplemented;

export const writeBlocks: (
  markdown: string,
  blocks: Readonly<Record<string, string>>,
) => Result<string, MigrationGuideError> = notImplemented;

export const runCli: (args: readonly string[]) => Promise<number> = notImplemented;
