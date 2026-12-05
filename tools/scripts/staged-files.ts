export interface StagedPartition {
  readonly whole: readonly string[];
  readonly partial: readonly string[];
}

export function splitNul(output: string): readonly string[] {
  throw notImplemented(output);
}

export function isFormattable(file: string): boolean {
  throw notImplemented(file);
}

export function isLintTarget(file: string): boolean {
  throw notImplemented(file);
}

export function partition(staged: readonly string[], unstaged: readonly string[]): StagedPartition {
  throw notImplemented(staged, unstaged);
}
