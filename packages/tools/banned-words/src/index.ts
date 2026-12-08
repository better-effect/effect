import { notImplemented } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import type { AllowListError } from './errors.ts';

export { AllowListError } from './errors.ts';

export interface BannedWord {
  readonly word: string;
  readonly fix: string;
  readonly allowedPhrases: readonly string[];
  readonly scopeOptionOnly?: true;
}

export interface Finding {
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly word: string;
  readonly fix: string;
  readonly expired?: string;
}

export interface ScanOptions {
  readonly root: string;
  readonly today: string;
}

export interface AllowEntry {
  readonly file: string;
  readonly text: string;
  readonly reason: string;
  readonly expires: string;
}

export const FINDING_ID = 'be/banned-word';

export const ALLOW_LIST_FILE = 'tools/scripts/banned-words-allow.json';

export const BANNED_WORDS: readonly BannedWord[] = Object.freeze([
  Object.freeze({
    word: 'adapter',
    fix: 'say airlock (inbound or outbound) or recipe',
    allowedPhrases: Object.freeze(['ports and adapters']),
  }),
  Object.freeze({
    word: 'onExit',
    fix: 'onExit is only the exit mode option of scope(fn, { onExit }); use onShutdown for a process-main callback',
    allowedPhrases: Object.freeze([]),
    scopeOptionOnly: true,
  }),
]);

export const SKIPPED_DIRECTORIES: readonly string[] = Object.freeze([
  'node_modules',
  'dist',
  'out-tsc',
  'coverage',
  'fixtures',
  '__fixtures__',
]);

export const DOC_DIRECTORIES: readonly string[] = Object.freeze([
  'docs/migration',
  'docs/agent-guide',
  'docs/rules',
]);

export const GENERATED_FROM_BUNDLES: readonly string[] = Object.freeze(['docs/migration/exports']);

export const MAPPING_DIRECTORY = 'packages/lint/src/mapping';

export const parseAllowList: (text: string) => SyncResult<readonly AllowEntry[], AllowListError> =
  notImplemented;

export const scan: (options: ScanOptions) => SyncResult<readonly Finding[], AllowListError> =
  notImplemented;

export const todayUtc: () => string = notImplemented;

export const main: (args: readonly string[], cwd: string, today?: string) => number =
  notImplemented;
