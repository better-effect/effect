import { beforeAll, describe, it } from '@rstest/core';
import { expectRowReported, loadRuns, hostsOf } from './expectations.ts';
import type { HostRow } from './expectations.ts';

const ROWS: readonly HostRow[] = [
  {
    id: 'LH-09',
    file: 'eval-call.ts',
    title: 'direct eval is reported by its owning tool',
    owner: 'eslint',
    rules: {
      oxlint: 'eslint(no-eval)',
      eslint: 'no-eval',
    },
  },
  {
    id: 'LH-10',
    file: 'function-constructor.ts',
    title: 'Function constructor is reported by its owning tool',
    owner: 'eslint',
    rules: {
      oxlint: 'eslint(no-new-func)',
      eslint: 'no-new-func',
    },
  },
  {
    id: 'LH-11',
    file: 'implied-eval.ts',
    title: 'string handler of setTimeout is reported by its owning tool',
    owner: 'eslint',
    rules: {
      oxlint: 'eslint(no-implied-eval)',
      eslint: '@typescript-eslint/no-implied-eval',
    },
  },
  {
    id: 'LH-12',
    file: 'implied-eval-interval.ts',
    title: 'string handler of setInterval is reported by its owning tool',
    owner: 'eslint',
    rules: {
      oxlint: 'eslint(no-implied-eval)',
      eslint: '@typescript-eslint/no-implied-eval',
    },
  },
  {
    id: 'LH-1798-02',
    file: 'console-call.ts',
    title: 'console call in package source is reported by eslint',
    rules: { eslint: 'no-console' },
  },
  {
    id: 'LH-1798-03',
    file: 'let-never-reassigned.ts',
    title: 'let that is never reassigned is reported by eslint',
    rules: { eslint: 'prefer-const' },
  },
  {
    id: 'LH-1792-1',
    file: 'preserve-caught-error.ts',
    title: 'a rethrow in catch without the cause is reported by eslint',
    owner: 'eslint',
    rules: { oxlint: 'eslint(preserve-caught-error)', eslint: 'preserve-caught-error' },
  },
  {
    id: 'LH-1792-2',
    file: 'promise-executor-return.ts',
    title: 'a promise executor that returns a value is reported by eslint',
    owner: 'eslint',
    rules: { oxlint: 'eslint(no-promise-executor-return)', eslint: 'no-promise-executor-return' },
  },
  {
    id: 'LH-1792-3',
    file: 'unsafe-finally.ts',
    title: '[regression] a return inside finally is reported by eslint',
    owner: 'eslint',
    rules: { oxlint: 'eslint(no-unsafe-finally)', eslint: 'no-unsafe-finally' },
  },
  {
    id: 'LH-1793-1',
    file: 'param-reassign.ts',
    title: 'assignment to a parameter is reported by eslint',
    rules: { eslint: 'no-param-reassign' },
  },
  {
    id: 'LH-1793-2',
    file: 'loose-equality.ts',
    title: 'loose equality is reported by eslint',
    rules: { eslint: 'eqeqeq' },
  },
  {
    id: 'LH-1793-3',
    file: 'template-curly.ts',
    title: 'placeholder text in a plain string is reported by eslint',
    rules: { eslint: 'no-template-curly-in-string' },
  },
  {
    id: 'LH-1795-1',
    file: 'multiple-resolved.ts',
    title: 'a promise resolved twice is reported by eslint',
    rules: { eslint: 'promise/no-multiple-resolved' },
  },
  {
    id: 'LH-1795-2',
    file: 'accumulating-spread.ts',
    title: 'a spread of the reduce accumulator is reported by oxlint',
    rules: { oxlint: 'oxc(no-accumulating-spread)' },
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
