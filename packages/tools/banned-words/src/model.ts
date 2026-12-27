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
  readonly name?: string;
}

export interface Locations {
  readonly packages: string;
  readonly docs: readonly string[];
  readonly generated: readonly string[];
  readonly mapping: string;
  readonly apiReports?: string;
  readonly exceptionsFile?: string;
}

export interface Exception {
  readonly package: string;
  readonly name: string;
  readonly word: string;
  readonly reason: string;
}

export interface Report {
  readonly package: string;
  readonly file: string;
  readonly text: string;
}

export interface ExportNameHit {
  readonly package: string;
  readonly file: string;
  readonly line: number;
  readonly name: string;
  readonly word: string;
}

export interface ScanOptions extends Locations {
  readonly root: string;
}

export interface Hit {
  readonly file: string;
  readonly line: number;
  readonly word: BannedWord;
  readonly source: string;
}

export const FINDING_ID = 'be/banned-word';

export const FP_WORDS: readonly string[] = Object.freeze([
  'flatMap',
  'Fiber',
  'Layer',
  'Cause',
  'Exit',
  'Tag',
  'succeedNow',
]);

export const FP_REPLACEMENT =
  'FP/Scala name: use the plain JS/TypeScript name for the same idea; if the word means exactly what it means on the platform, add an exception with a one-line reason to the caller-supplied exception file';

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

export const OWN_SCOPE = '@better-effect/';

export const FENCE_MARKER = Object.freeze(/^(```+|~~~+)(.*)$/);
