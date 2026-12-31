export const BUILD_FOLDERS: readonly string[] = Object.freeze([
  'node_modules',
  '.nx',
  'dist',
  'out-tsc',
  'coverage',
  '.rslib',
  '.astro',
]);
export const BUILD_FILES: readonly string[] = Object.freeze(['be-check.jsonl']);
const HUSKY_GENERATED = '.husky/_';
const BUILD_FILE_SUFFIX = '.tsbuildinfo';

function isHuskyGenerated(path: string): boolean {
  return path === HUSKY_GENERATED || path.startsWith(`${HUSKY_GENERATED}/`);
}

function isBuildOutput(path: string): boolean {
  const parts = path.split('/');
  return (
    isHuskyGenerated(path) ||
    BUILD_FILES.includes(path) ||
    parts.some((part) => BUILD_FOLDERS.includes(part)) ||
    parts.at(-1)?.endsWith(BUILD_FILE_SUFFIX) === true
  );
}

export function isClonedOutput(path: string): boolean {
  return isBuildOutput(path) && !BUILD_FILES.includes(path);
}

export function workIgnored(paths: readonly string[]): readonly string[] {
  return paths.filter((each) => !isBuildOutput(each));
}
