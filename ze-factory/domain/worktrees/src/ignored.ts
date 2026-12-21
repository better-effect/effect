export const BUILD_FOLDERS: readonly string[] = Object.freeze([
  'node_modules',
  '.nx',
  'dist',
  'out-tsc',
  'coverage',
  '.rslib',
  'tmp',
  '.husky',
]);

export function workIgnored(paths: readonly string[]): readonly string[] {
  return paths.filter((each) => !each.split('/').some((part) => BUILD_FOLDERS.includes(part)));
}
