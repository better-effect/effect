/* eslint-disable @better-effect/no-generic-error, @typescript-eslint/no-unused-vars -- RED stub: GREEN replaces every body (docs/process.md, RED scope) */
export interface StagedPartition {
  readonly whole: readonly string[];
  readonly partial: readonly string[];
}

export function splitNul(_output: string): readonly string[] {
  throw new Error('not implemented');
}

export function isFormattable(_file: string): boolean {
  throw new Error('not implemented');
}

export function isLintTarget(_file: string): boolean {
  throw new Error('not implemented');
}

export function partition(
  _staged: readonly string[],
  _unstaged: readonly string[],
): StagedPartition {
  throw new Error('not implemented');
}
