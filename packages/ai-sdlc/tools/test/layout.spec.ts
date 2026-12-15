import { existsSync, globSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import config from '../rstest.config.ts';

const PROJECT = path.resolve(import.meta.dirname, '..');
const REPOSITORY = path.resolve(PROJECT, '../../..');
const SPEC_SUFFIX = '.spec.ts';
const EVERY_SPEC = 'test/**/*.spec.ts';
const OLD_TESTS = 'tools/scripts/test';
const EXPECTED_SUITES: readonly string[] = [
  'layout',
  'm2',
  'pick',
  'pick-cache',
  'pick-gh',
  'process-doc',
  'process-trace',
];
const NEW_SUITES: readonly string[] = ['layout', 'm2'];
const MOVED_SUITES: readonly string[] = EXPECTED_SUITES.filter(
  (suite) => !NEW_SUITES.includes(suite),
);

const suiteOf = (file: string): string => path.basename(file, SPEC_SUFFIX);

function discovered(include: readonly string[]): readonly string[] {
  const files = include.flatMap((pattern) => globSync(pattern, { cwd: PROJECT }));
  return [...new Set(files.filter((file) => file.endsWith(SPEC_SUFFIX)).map(suiteOf))].toSorted();
}

const missingFrom = (found: readonly string[]): readonly string[] =>
  EXPECTED_SUITES.filter((suite) => !found.includes(suite));

describe('[layout] the AI SDLC tool suites under packages/ai-sdlc/tools', () => {
  it('[LAY-01] the include of the rstest config discovers the suites that ran under tools before the move', () => {
    expect(config.exclude).toBeUndefined();
    expect(discovered(config.include ?? [])).toStrictEqual(EXPECTED_SUITES);
  });

  it('[LAY-02] an include that drops process-trace misses it, so the comparison fails', () => {
    const narrowed = [
      'test/layout.spec.ts',
      'test/m2.spec.ts',
      'test/pick*.spec.ts',
      'test/process-doc.spec.ts',
    ];
    expect(missingFrom(discovered(narrowed))).toStrictEqual(['process-trace']);
  });

  it('[LAY-03] the config rejects an empty discovery, and an include that finds no file misses every suite', () => {
    expect(config.passWithNoTests).toBe(false);
    expect(discovered(['test/none/*.spec.ts'])).toStrictEqual([]);
    expect(missingFrom(discovered(['test/none/*.spec.ts']))).toStrictEqual(EXPECTED_SUITES);
  });

  it('[LAY-04] every spec file under test is inside the include', () => {
    expect(discovered([EVERY_SPEC])).toStrictEqual(discovered(config.include ?? []));
  });

  it('[LAY-05] no moved suite stays at its old path under tools', () => {
    const left = MOVED_SUITES.filter((suite) =>
      existsSync(path.join(REPOSITORY, OLD_TESTS, `${suite}${SPEC_SUFFIX}`)),
    );
    expect(left).toStrictEqual([]);
  });
});
