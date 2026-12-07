export const WORKSPACE_ROOT_PREFIX = '{workspaceRoot}/';

const WILDCARDS: ReadonlyMap<string, string> = new Map([
  ['**/', '(?:.*/)?'],
  ['**', '.*'],
  ['*', '[^/]*'],
]);
const WILDCARD_SPLIT = /(\*\*\/|\*\*|\*)/u;
const REGEXP_SYNTAX = /[$()+.?[\\\]^{|}]/gu;

function matchesGlob(file: string, glob: string): boolean {
  const source = glob
    .split(WILDCARD_SPLIT)
    .map((part) => WILDCARDS.get(part) ?? part.replaceAll(REGEXP_SYNTAX, String.raw`\$&`))
    .join('');
  return new RegExp(`^${source}$`, 'u').test(file);
}

function pathOf(input: unknown): string | undefined {
  return typeof input === 'string' && input.startsWith(WORKSPACE_ROOT_PREFIX)
    ? input.slice(WORKSPACE_ROOT_PREFIX.length)
    : undefined;
}

export function watches(inputs: readonly unknown[], file: string): boolean {
  return inputs.some((input) => {
    const glob = pathOf(input);
    return glob !== undefined && matchesGlob(file, glob);
  });
}

export function redundantInputs(inputs: readonly unknown[]): readonly string[] {
  const paths = inputs.map(pathOf);
  return paths.flatMap((own, index) => {
    if (own === undefined) return [];
    const covered = paths.some(
      (other, at) => at !== index && other !== undefined && matchesGlob(own, other),
    );
    return covered ? [`${WORKSPACE_ROOT_PREFIX}${own}`] : [];
  });
}
