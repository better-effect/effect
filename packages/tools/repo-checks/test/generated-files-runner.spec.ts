import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { REPOSITORY_ROOT } from '../src/index.ts';
import { generatorProblems, markedFiles, runnerGenerators } from './support/generated-files.ts';

const ATTRIBUTES = [
  '# a comment',
  'packages/*/etc/*.api.md linguist-generated=true generator=nx:api-report-write gate=check:a',
  '/pnpm-lock.yaml linguist-generated=true generator=tool:pnpm gate=ci:frozen-lockfile',
  '*.png binary',
].join('\n');
const REPORTS = {
  writes: 'packages/$1/etc/$1.api.md',
  command: ['pnpm', 'nx', 'run', '$1:api-report-write'],
};

const read = (file: string): string => readFileSync(path.join(REPOSITORY_ROOT, file), 'utf8');

describe('the runner writes each generated file that .gitattributes names', () => {
  it('[GFR-01] a line with a generator is a marked file, and other lines are none', () => {
    expect(markedFiles(ATTRIBUTES)).toStrictEqual([
      { pattern: 'packages/*/etc/*.api.md', generator: 'nx:api-report-write' },
      { pattern: 'pnpm-lock.yaml', generator: 'tool:pnpm' },
    ]);
    expect(markedFiles('')).toStrictEqual([]);
  });

  it('[GFR-02] an entry with the command and the place of the file is enough, and a file of a tool needs none', () => {
    expect(generatorProblems(markedFiles(ATTRIBUTES), [REPORTS])).toStrictEqual([]);
  });

  it('[GFR-03] a missing entry, another command and another place are problems that name the file', () => {
    const problem =
      '.gitattributes: packages/*/etc/*.api.md has the generator nx:api-report-write, and no entry of "generators" in ze-factory/config/ze-factory.json runs it for that place. Add the entry';
    const marked = markedFiles(ATTRIBUTES);
    expect(generatorProblems(marked, [])).toStrictEqual([problem]);
    const command = ['pnpm', 'nx', 'run', '$1:other'];
    expect(generatorProblems(marked, [{ ...REPORTS, command }])).toStrictEqual([problem]);
    expect(generatorProblems(marked, [{ ...REPORTS, writes: 'docs/' }])).toStrictEqual([problem]);
  });

  it('[GFR-04] a config with no generators or with a broken entry gives no entry', () => {
    expect(runnerGenerators('{}')).toStrictEqual([]);
    expect(runnerGenerators('{"generators":[{"writes":"a"},1]}')).toStrictEqual([]);
  });

  it('[GFR-06] an entry that writes a list of places counts for each place', () => {
    const command = ['pnpm', 'x'];
    const config = JSON.stringify({ generators: [{ writes: ['a.md', 'b/', 3], command }] });
    expect(runnerGenerators(config)).toStrictEqual([
      { writes: 'a.md', command },
      { writes: 'b/', command },
    ]);
  });

  it('[GFR-05] each marked file of this repository has its entry, and the rules page is marked', () => {
    const marked = markedFiles(read('.gitattributes'));
    expect(marked.map(({ pattern }) => pattern)).toContain('docs/rules/lint-rules.md');
    const entries = runnerGenerators(read('ze-factory/config/ze-factory.json'));
    expect(entries.length).toBeGreaterThan(0);
    expect(generatorProblems(marked, entries)).toStrictEqual([]);
  });
});
