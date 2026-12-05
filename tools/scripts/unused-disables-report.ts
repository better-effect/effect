/* eslint-disable @better-effect/kernel-boundary, @better-effect/no-generic-error, @typescript-eslint/no-unused-vars -- RED stub: GREEN replaces every body (docs/process.md, RED scope) */
import type { LintReport } from './unused-disables.ts';

export const REPORT_PREFIX = 'unused-disables:';
export const EXIT_FINDINGS = 1;
export const EXIT_SETUP = 2;

export interface DirectiveLinter {
  readonly lintText: (text: string, filePath: string) => Promise<readonly LintReport[]>;
  readonly close: () => Promise<void>;
}

export interface UnusedDisablesIo {
  readonly candidateFiles: () => Promise<readonly string[]>;
  readonly readText: (file: string) => Promise<string>;
  readonly startEngine: () => Promise<DirectiveLinter>;
}

export function main(_args: readonly string[], _io?: UnusedDisablesIo): Promise<number> {
  throw new Error('not implemented');
}
