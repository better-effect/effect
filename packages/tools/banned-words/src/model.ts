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

export interface Hit {
  readonly file: string;
  readonly line: number;
  readonly word: BannedWord;
  readonly source: string;
}

export const FINDING_ID = 'be/banned-word';

export const ALLOW_LIST_FILE = 'tools/scripts/banned-words-allow.json';

export const ON_EXIT: BannedWord = Object.freeze({
  word: 'onExit',
  fix: 'onExit is only the exit mode option of scope(fn, { onExit }); use onShutdown for a process-main callback',
  allowedPhrases: Object.freeze([]),
  scopeOptionOnly: true,
});

export const BANNED_WORDS: readonly BannedWord[] = Object.freeze([
  Object.freeze({
    word: 'adapter',
    fix: 'say airlock (inbound or outbound) or recipe',
    allowedPhrases: Object.freeze(['ports and adapters']),
  }),
  ON_EXIT,
]);

export const PLAIN_WORDS: readonly BannedWord[] = Object.freeze(
  BANNED_WORDS.filter((word) => !word.scopeOptionOnly),
);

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
  'docs/specs/api-sources',
]);

export const GENERATED_FROM_BUNDLES: readonly string[] = Object.freeze(['docs/migration/exports']);

export const MAPPING_DIRECTORY = 'packages/lint/src/mapping';

export const SOURCE_EXTENSIONS: readonly string[] = Object.freeze(['.ts', '.tsx', '.mts', '.cts']);

export const DOC_EXTENSIONS: readonly string[] = Object.freeze([
  '.md',
  '.txt',
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.json',
]);

export const DOC_CODE_EXTENSIONS: readonly string[] = Object.freeze(['.ts', '.tsx', '.js', '.mjs']);

export const CODE_FENCE_LANGUAGES: readonly string[] = Object.freeze([
  'ts',
  'tsx',
  'typescript',
  'js',
  'jsx',
  'javascript',
  'mts',
]);

export const MAPPING_DATA_KEYS: readonly string[] = Object.freeze(['member', 'from']);

export const SCOPE_CALL = 'scope(';

export const DATE = Object.freeze(/^\d{4}-\d{2}-\d{2}$/);

export const OWN_SCOPE = '@better-effect/';

export const FENCE_MARKER = Object.freeze(/^(```+|~~~+)(.*)$/);
