import { beforeAll, describe, it } from '@rstest/core';
import { expectRowReported, loadRuns, hostsOf } from './expectations.ts';
import type { HostRow } from './expectations.ts';

const ROWS: readonly HostRow[] = [
  {
    id: 'LH-1803-01',
    file: 'array-for-each.ts',
    title: 'forEach over an array is reported by eslint',
    owner: 'eslint',
    rules: { oxlint: 'unicorn(no-array-for-each)', eslint: 'unicorn/no-for-each' },
  },
  {
    id: 'LH-1803-02',
    file: 'array-reduce.ts',
    title: 'reduce with a reducer that fills a record is reported by eslint',
    owner: 'eslint',
    rules: { oxlint: 'unicorn(no-array-reduce)', eslint: 'unicorn/no-array-reduce' },
  },
  {
    id: 'LH-1803-03',
    file: 'array-last.ts',
    title: 'indexing with length minus one is reported by eslint',
    owner: 'eslint',
    rules: { oxlint: 'unicorn(prefer-at)', eslint: 'unicorn/prefer-at' },
  },
  {
    id: 'LH-1803-04',
    file: 'string-replace-all.ts',
    title: 'replace with a global pattern is reported by eslint',
    owner: 'eslint',
    rules: {
      oxlint: 'unicorn(prefer-string-replace-all)',
      eslint: 'unicorn/prefer-string-replace-all',
    },
  },
  {
    id: 'LH-1803-05',
    file: 'module-globals.ts',
    title: 'the __dirname global is reported by eslint',
    owner: 'eslint',
    rules: { oxlint: 'unicorn(prefer-module)', eslint: 'unicorn/prefer-module' },
  },
  {
    id: 'LH-1803-06',
    file: 'catch-name.ts',
    title: 'a catch parameter not named error is reported by eslint',
    owner: 'eslint',
    rules: { oxlint: 'unicorn(catch-error-name)', eslint: 'unicorn/catch-error-name' },
  },
  {
    id: 'LH-1803-07',
    file: 'structured-clone.ts',
    title: 'a JSON round trip copy is reported by eslint',
    owner: 'eslint',
    rules: {
      oxlint: 'unicorn(prefer-structured-clone)',
      eslint: 'unicorn/prefer-structured-clone',
    },
  },
  {
    id: 'LH-1803-08',
    file: 'node-protocol.ts',
    title: 'a built-in module imported without the node: prefix is reported by eslint',
    owner: 'eslint',
    rules: { oxlint: 'unicorn(prefer-node-protocol)', eslint: 'unicorn/prefer-node-protocol' },
  },
  {
    id: 'LH-1803-09',
    file: 'BadFileName.ts',
    title: 'a file name that is not kebab-case is reported by eslint',
    owner: 'eslint',
    rules: { oxlint: 'unicorn(filename-case)', eslint: 'unicorn/filename-case' },
  },
  {
    id: 'LH-1803-10',
    file: 'promise-then.ts',
    title: 'a then call is reported by eslint',
    owner: 'eslint',
    rules: { oxlint: 'promise(prefer-await-to-then)', eslint: 'promise/prefer-await-to-then' },
  },
  {
    id: 'LH-1803-11',
    file: 'promise-param-names.ts',
    title: 'a promise executor with other parameter names is reported by eslint',
    owner: 'eslint',
    rules: { oxlint: 'promise(param-names)', eslint: 'promise/param-names' },
  },
  {
    id: 'LH-1803-12',
    file: 'promise-nesting.ts',
    title: 'a then nested in a then is reported by eslint',
    owner: 'eslint',
    rules: { oxlint: 'promise(no-nesting)', eslint: 'promise/no-nesting' },
  },
  {
    id: 'LH-1803-13',
    file: 'promise-return-wrap.ts',
    title: 'a resolved promise returned from then is reported by eslint',
    owner: 'eslint',
    rules: { oxlint: 'promise(no-return-wrap)', eslint: 'promise/no-return-wrap' },
  },
];

describe('lint hosts', () => {
  beforeAll(async () => {
    await loadRuns(hostsOf(ROWS), ['violations']);
  });

  for (const row of ROWS) {
    it(`[${row.id}] ${row.title}`, () => {
      expectRowReported(row);
    });
  }
});
