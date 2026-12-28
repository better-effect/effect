import { errorCode, errorMessage } from '@better-effect/kernel/guards';
import { ScriptIoError } from '@better-effect/tools-io/script-io-error';

export type SampleMode = 'run' | 'fragment';

export type ProblemKind = 'type' | 'exit' | 'timeout' | 'network' | 'marker' | 'language' | 'setup';

export interface DocSample {
  readonly page: string;
  readonly line: number;
  readonly code: string;
  readonly mode: SampleMode;
  readonly expectedExit: number;
}

export interface SampleProblem {
  readonly file: string;
  readonly line: number;
  readonly column?: number;
  readonly kind: ProblemKind;
  readonly message: string;
}

export interface PageScan {
  readonly samples: readonly DocSample[];
  readonly problems: readonly SampleProblem[];
  readonly references: number;
}

export interface SampleRun {
  readonly status: number | null;
  readonly stderr: string;
}

export interface DocSampleOptions {
  readonly pageRoot: string;
  readonly workspace: string;
  readonly timeoutMs?: number;
}

export interface DocSampleReport {
  readonly pages: number;
  readonly samples: number;
  readonly problems: readonly SampleProblem[];
  readonly references: number;
}

export const SAMPLE_PAGE_GLOBS: readonly string[] = ['packages/*/docs/*.md', 'docs/**/*.md'];

export const RUN_LANGUAGES: readonly string[] = ['ts', 'typescript', 'mts'];

export const FOREIGN_LANGUAGES: readonly string[] = ['tsx', 'jsx', 'js', 'mjs', 'javascript'];

export const FRAGMENT_MARKER = 'fragment';

export const REFERENCE_MARKER = 'reference';

export const EXIT_MARKER_PATTERN = /^exit=(\d+)$/u;

export const MIN_EXIT_CODE = 1;

export const MAX_EXIT_CODE = 255;

export const DEFAULT_EXPECTED_EXIT = 0;

export const SAMPLE_TIMEOUT_MS = 20_000;

export const NETWORK_EXIT_CODE = 97;

export const NETWORK_MARKER = 'doc-sample-guard: network connection refused';

export const STDERR_LINES = 5;

export const NODE_NOISE_PATTERN = /^(\(node:|ExperimentalWarning)/u;

export const SCRATCH_DIR = '.nx/doc-samples';

export const SAMPLE_DEPENDENCIES: readonly string[] = ['zod', 'drizzle-orm', 'drizzle-zod'];

export const SAMPLE_DEPENDENCY_HOST = 'packages/schema';

export const SETUP_FILE = 'doc-samples';

export const USAGE = 'usage: node tools/scripts/doc-sample-run.ts [--pages <dir>]';

export const markerMessage = (word: string): string =>
  `unknown word "${word}"; use "fragment", "reference" or "exit=<${String(MIN_EXIT_CODE)} to ${String(MAX_EXIT_CODE)}>", one of them at most`;

export const referenceLine = (count: number): string =>
  `doc-samples: ${String(count)} reference blocks, not checked`;

export const languageMessage = (language: string): string =>
  `a ${language} block is not a sample; write it as ts, or mark it "ts fragment"`;

export function ioFailureOf(thrown: unknown): ScriptIoError {
  return new ScriptIoError({ message: errorMessage(thrown), code: errorCode(thrown) });
}
