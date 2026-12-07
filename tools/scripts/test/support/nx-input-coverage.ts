import path from 'node:path';

export const WORKSPACE_ROOT_PREFIX = '{workspaceRoot}/';

function pathOf(input: unknown): string | undefined {
  return typeof input === 'string' && input.startsWith(WORKSPACE_ROOT_PREFIX)
    ? input.slice(WORKSPACE_ROOT_PREFIX.length)
    : undefined;
}

export function watches(inputs: readonly unknown[], file: string): boolean {
  return inputs.some((input) => {
    const glob = pathOf(input);
    return glob !== undefined && path.matchesGlob(file, glob);
  });
}

export function redundantInputs(inputs: readonly unknown[]): readonly string[] {
  const paths = inputs.map(pathOf);
  return paths.flatMap((own, index) => {
    if (own === undefined) return [];
    const covered = paths.some(
      (other, at) => at !== index && other !== undefined && path.matchesGlob(own, other),
    );
    return covered ? [`${WORKSPACE_ROOT_PREFIX}${own}`] : [];
  });
}
