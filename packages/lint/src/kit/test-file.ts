const TEST_DIRECTORIES: ReadonlySet<string> = new Set(['test', '__tests__']);
const TEST_SUFFIX = /\.(test|spec)\.[^./]+$/;

/** True for test files: `*.test.*`, `*.spec.*`, or any file under a `test/` or `__tests__/` directory. */
export function isTestFile(filename: string): boolean {
  const segments = filename.replaceAll('\\', '/').split('/');
  const base = segments[segments.length - 1] ?? '';
  if (TEST_SUFFIX.test(base)) return true;
  return segments.slice(0, -1).some((segment) => TEST_DIRECTORIES.has(segment));
}
