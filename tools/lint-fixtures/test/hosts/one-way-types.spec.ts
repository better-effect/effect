import { beforeAll, describe, it } from '@rstest/core';
import { expectRowReported, loadRuns, hostsOf } from './expectations.ts';
import type { HostRow } from './expectations.ts';

const ROWS: readonly HostRow[] = [
  {
    id: 'LH-1801-01',
    file: 'array-generic.ts',
    title: 'generic Array type is reported by rslint',
    rules: { rslint: '@typescript-eslint/array-type' },
  },
  {
    id: 'LH-1801-02',
    file: 'interface-style.ts',
    title: 'object type alias is reported by rslint',
    rules: { rslint: '@typescript-eslint/consistent-type-definitions' },
  },
  {
    id: 'LH-1801-03',
    file: 'indexed-signature.ts',
    title: 'index signature object is reported by rslint',
    rules: { rslint: '@typescript-eslint/consistent-indexed-object-style' },
  },
  {
    id: 'LH-1801-04',
    file: 'generic-constructor.ts',
    title: 'generic arguments on the constructor are reported by rslint',
    rules: { rslint: '@typescript-eslint/consistent-generic-constructors' },
  },
  {
    id: 'LH-1801-05',
    file: 'inferrable-type.ts',
    title: 'annotation that repeats the literal type is reported by rslint',
    rules: { rslint: '@typescript-eslint/no-inferrable-types' },
  },
  {
    id: 'LH-1801-06',
    file: 'public-modifier.ts',
    title: 'public modifier is reported by rslint',
    rules: { rslint: '@typescript-eslint/explicit-member-accessibility' },
  },
  {
    id: 'LH-1801-07',
    file: 'literal-getter.ts',
    title: 'getter that returns a literal is reported by rslint',
    rules: { rslint: '@typescript-eslint/class-literal-property-style' },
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
