export const FORMAT_EXTENSIONS: readonly string[] = Object.freeze([
  '.ts',
  '.mts',
  '.cts',
  '.js',
  '.mjs',
  '.cjs',
  '.jsx',
  '.tsx',
  '.json',
  '.jsonc',
  '.md',
  '.yaml',
  '.yml',
  '.toml',
]);

export const LINT_SCOPE: Readonly<RegExp> = Object.freeze(
  /^(?:packages\/[^/]+\/.+|tools\/(?:scripts|lint-local|lint-fixtures\/(?:test|clean))\/.+|tools\/rstest\.config)\.ts$/s,
);

export interface StagedPartition {
  readonly whole: readonly string[];
  readonly partial: readonly string[];
}

export function splitNul(output: string): readonly string[] {
  return output.split('\0').filter((name) => name !== '');
}

export function isFormattable(file: string): boolean {
  return FORMAT_EXTENSIONS.some((extension) => file.endsWith(extension));
}

export function isLintTarget(file: string): boolean {
  return LINT_SCOPE.test(file);
}

export function partition(staged: readonly string[], unstaged: readonly string[]): StagedPartition {
  const changed = new Set(unstaged);
  return {
    whole: staged.filter((file) => !changed.has(file)),
    partial: staged.filter((file) => changed.has(file)),
  };
}
