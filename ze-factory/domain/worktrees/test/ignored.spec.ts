import { describe, expect, it } from '@rstest/core';
import { isClonedOutput, workIgnored } from '../src/ignored.ts';

describe('ignored work: unit tests generated from this BDD description: Given the ignored paths that git status lists in a worktree, When the runner asks which of them are work, Then build and cache output (the build folders at any depth, the generated .husky/_ at the worktree root and any .tsbuildinfo file) is no work and every other ignored path is work, among them tmp, a nested .husky and a look-alike name, and the be-check.jsonl output at the root is no work while one in a folder is (ADWT-97), and a copy of a room takes the build output but neither work nor the check output of a run (ADWT-99B)', () => {
  it('[ADWT-97] the build folders at any depth, the generated .husky/_ at the root, .astro and a .tsbuildinfo file are no work (valid)', () => {
    expect(
      workIgnored([
        'node_modules/',
        '.nx/',
        'packages/core/dist/',
        'packages/core/out-tsc/',
        'coverage/',
        '.rslib/',
        '.astro/',
        'site/.astro/',
        '.husky/_/',
        '.husky/_/pre-push',
        'tsconfig.tsbuildinfo',
        'packages/core/tsconfig.lib.tsbuildinfo',
        'be-check.jsonl',
      ]),
    ).toStrictEqual([]);
  });

  it('[ADWT-98] tmp, the rest of .husky, a nested .husky/_ and look-alike names are work (invalid)', () => {
    const work = [
      'tmp/',
      'packages/a/tmp/x.txt',
      '.husky/local-notes.md',
      '.husky/_x/file',
      'packages/a/.husky/_/pre-push',
      'notes/agent.md',
      'ai-plans/blocker-notes.md',
      'tsbuildinfo',
      'a.tsbuildinfo.bak',
      'distant/file',
      'packages/a/be-check.jsonl',
      'be-check.jsonl.bak',
    ];
    expect(workIgnored([...work, 'node_modules/'])).toStrictEqual(work);
  });

  it('[ADWT-99] an empty list gives no work, and the order of the work paths is kept (exceptional)', () => {
    expect(workIgnored([])).toStrictEqual([]);
    expect(workIgnored(['b.txt', 'node_modules/', 'a.txt'])).toStrictEqual(['b.txt', 'a.txt']);
  });

  it('[ADWT-99B] a copy of a room takes build output, and takes neither the be-check.jsonl output nor a work file nor an empty path (valid, invalid, exceptional)', () => {
    const paths = ['node_modules', 'packages/core/dist', '.husky/_', 'be-check.jsonl', 'tmp', ''];
    expect(paths.filter(isClonedOutput)).toStrictEqual([
      'node_modules',
      'packages/core/dist',
      '.husky/_',
    ]);
  });
});
