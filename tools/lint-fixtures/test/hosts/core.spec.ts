import { beforeAll, describe, it } from '@rstest/core';
import { expectRowReported, loadRuns, hostsOf } from './expectations.ts';
import type { HostRow } from './expectations.ts';

const ROWS: readonly HostRow[] = [
  {
    id: 'LH-09',
    file: 'eval-call.ts',
    title: 'direct eval is reported by every host',
    rules: {
      oxlint: 'eslint(no-eval)',
      rslint: 'no-eval',
      eslint: 'no-eval',
    },
  },
  {
    id: 'LH-10',
    file: 'function-constructor.ts',
    title: 'Function constructor is reported by every host',
    rules: {
      oxlint: 'eslint(no-new-func)',
      rslint: 'no-new-func',
      eslint: 'no-new-func',
    },
  },
  {
    id: 'LH-11',
    file: 'implied-eval.ts',
    title: 'string handler of setTimeout is reported by every host',
    rules: {
      oxlint: 'eslint(no-implied-eval)',
      rslint: '@typescript-eslint/no-implied-eval',
      eslint: '@typescript-eslint/no-implied-eval',
    },
  },
  {
    id: 'LH-12',
    file: 'implied-eval-interval.ts',
    title: 'string handler of setInterval is reported by every host',
    rules: {
      oxlint: 'eslint(no-implied-eval)',
      rslint: '@typescript-eslint/no-implied-eval',
      eslint: '@typescript-eslint/no-implied-eval',
    },
  },
  {
    id: 'LH-1798-02',
    file: 'console-call.ts',
    title: 'console call in package source is reported by rslint',
    rules: { rslint: 'no-console' },
  },
  {
    id: 'LH-1798-03',
    file: 'let-never-reassigned.ts',
    title: 'let that is never reassigned is reported by rslint',
    rules: { rslint: 'prefer-const' },
  },
  {
    id: 'LH-1793-1',
    file: 'param-reassign.ts',
    title: 'assignment to a parameter is reported by rslint',
    rules: { rslint: 'no-param-reassign' },
  },
  {
    id: 'LH-1793-2',
    file: 'loose-equality.ts',
    title: 'loose equality is reported by rslint',
    rules: { rslint: 'eqeqeq' },
  },
  {
    id: 'LH-1793-3',
    file: 'template-curly.ts',
    title: 'placeholder text in a plain string is reported by rslint',
    rules: { rslint: 'no-template-curly-in-string' },
  },
  {
    id: 'LH-1795-1',
    file: 'multiple-resolved.ts',
    title: 'a promise resolved twice is reported by rslint',
    rules: { rslint: 'promise/no-multiple-resolved' },
  },
  {
    id: 'LH-1795-2',
    file: 'accumulating-spread.ts',
    title: 'a spread of the reduce accumulator is reported by oxlint',
    rules: { oxlint: 'oxc(no-accumulating-spread)' },
  },
  {
    id: 'LH-1804-01',
    file: 'object-shorthand.ts',
    title: 'a property written name: name is reported by rslint',
    rules: { rslint: 'object-shorthand' },
  },
  {
    id: 'LH-1804-02',
    file: 'prefer-template.ts',
    title: 'string concatenation with a variable is reported by rslint',
    rules: { rslint: 'prefer-template' },
  },
  {
    id: 'LH-1804-03',
    file: 'object-has-own.ts',
    title: 'hasOwnProperty through the prototype is reported by rslint',
    rules: { rslint: 'prefer-object-has-own' },
  },
  {
    id: 'LH-1804-04',
    file: 'logical-assignment.ts',
    title: 'a = a || b is reported by rslint',
    rules: { rslint: 'logical-assignment-operators' },
  },
  {
    id: 'LH-1804-05',
    file: 'nested-ternary.ts',
    title: 'a nested conditional expression is reported by rslint',
    rules: { rslint: 'no-nested-ternary' },
  },
  {
    id: 'LH-1804-06',
    file: 'return-assign.ts',
    title: 'an assignment in a return statement is reported by rslint',
    rules: { rslint: 'no-return-assign' },
  },
  {
    id: 'LH-1804-07',
    file: 'sequences.ts',
    title: 'the comma operator is reported by rslint',
    rules: { rslint: 'no-sequences' },
  },
  {
    id: 'LH-1804-08',
    file: 'multi-assign.ts',
    title: 'a chained assignment is reported by rslint',
    rules: { rslint: 'no-multi-assign' },
  },
  {
    id: 'LH-1804-09',
    file: 'labels.ts',
    title: 'a labeled statement is reported by rslint',
    rules: { rslint: 'no-labels' },
  },
  {
    id: 'LH-1804-10',
    file: 'implicit-coercion.ts',
    title: 'double negation is reported by rslint',
    rules: { rslint: 'no-implicit-coercion' },
  },
  {
    id: 'LH-1804-11',
    file: 'yoda.ts',
    title: 'a comparison with the literal first is reported by rslint',
    rules: { rslint: 'yoda' },
  },
  {
    id: 'LH-1804-12',
    file: 'else-return.ts',
    title: 'an else after a return is reported by rslint',
    rules: { rslint: 'no-else-return' },
  },
  {
    id: 'LH-1804-13',
    file: 'lonely-if.ts',
    title: 'an if alone in an else block is reported by rslint',
    rules: { rslint: 'no-lonely-if' },
  },
  {
    id: 'LH-1804-14',
    file: 'useless-return.ts',
    title: 'a return with no value at the end of a function is reported by rslint',
    rules: { rslint: 'no-useless-return' },
  },
  {
    id: 'LH-1804-15',
    file: 'array-callback-return.ts',
    title: 'a map callback that returns nothing is reported by rslint',
    rules: { rslint: 'array-callback-return' },
  },
  {
    id: 'LH-1804-16',
    file: 'self-compare.ts',
    title: 'comparing a value with itself is reported by rslint',
    rules: { rslint: 'no-self-compare' },
  },
  {
    id: 'LH-1804-17',
    file: 'radix.ts',
    title: 'parseInt without a radix is reported by rslint',
    rules: { rslint: 'radix' },
  },
  {
    id: 'LH-1804-18',
    file: 'symbol-description.ts',
    title: 'Symbol without a description is reported by rslint',
    rules: { rslint: 'symbol-description' },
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
