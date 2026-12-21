import { describe, expect, it } from '@rstest/core';
import { workIgnored } from '../src/ignored.ts';

describe('ignored work: unit tests generated from this BDD description: Given the ignored paths that git status lists in a worktree, When the runner asks which of them are work, Then build and cache output (the build folders at any depth, the generated .husky/_ at the worktree root and any .tsbuildinfo file) is no work and every other ignored path is work, among them tmp, a nested .husky and a look-alike name (ADWT-97)', () => {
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
    ];
    expect(workIgnored([...work, 'node_modules/'])).toStrictEqual(work);
  });

  it('[ADWT-99] an empty list gives no work, and the order of the work paths is kept (exceptional)', () => {
    expect(workIgnored([])).toStrictEqual([]);
    expect(workIgnored(['b.txt', 'node_modules/', 'a.txt'])).toStrictEqual(['b.txt', 'a.txt']);
  });
});
