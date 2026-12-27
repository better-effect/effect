import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { compileScratch } from '../../kernel/test/support/scratch-compile.ts';
import type { ScratchProject } from '../../kernel/test/support/scratch-compile.ts';

const CORE_DIR = fileURLToPath(new URL('..', import.meta.url));
const REPOSITORY_DIR = join(CORE_DIR, '..', '..');
const SCRATCH_PROJECT: ScratchProject = {
  scratchRoot: join(CORE_DIR, 'node_modules'),
  typetestConfigPath: join(CORE_DIR, 'test', 'tsconfig.typetest.json'),
  baseConfigPath: join(REPOSITORY_DIR, 'tsconfig.base.json'),
  tscPath: join(REPOSITORY_DIR, 'node_modules', 'typescript', 'lib', 'tsc.js'),
};

const preludeFor = (combinator: string): string =>
  [
    `import { NamedError, op, ${combinator} } from '../../src/index.ts';`,
    '',
    "class Denied extends NamedError('Denied')<{ readonly code: number }> {}",
    "const source = op<{ errors: Denied }>('source')(({ fail }) => fail(new Denied({ code: 1 })));",
    "const second = op('second')(async () => Promise.resolve('second'));",
    'export const pair = [source, second];',
  ].join('\n');

type Row = readonly [label: string, combinator: string, line: string];

const VALID_ROWS: readonly Row[] = [
  [
    'recover with a value handler',
    'recover',
    'export const a = recover(source, { Denied: () => 1 });',
  ],
  [
    'recover with an async value handler',
    'recover',
    'export const a = recover(source, { Denied: async () => Promise.resolve(1) });',
  ],
  ['orElse with an op handler', 'orElse', 'export const a = orElse(source, () => second);'],
  [
    'timeout with an op in the orElse option',
    'timeout',
    'export const a = timeout(source, 5, { orElse: () => second });',
  ],
];

const INVALID_ROWS: readonly Row[] = [
  ['orElse with a value handler', 'orElse', 'export const a = orElse(source, () => 1);'],
  [
    'orElse with an async handler that returns an op',
    'orElse',
    'export const a = orElse(source, async () => second);',
  ],
  [
    'orElse with an async value handler',
    'orElse',
    'export const a = orElse(source, async () => 1);',
  ],
  [
    'timeout with a value in the orElse option',
    'timeout',
    'export const a = timeout(source, 5, { orElse: () => 1 });',
  ],
];

const sourceOf = (combinator: string, line: string): string => `${preludeFor(combinator)}\n${line}`;

describe('core/handler-kinds', () => {
  it.each(VALID_ROWS)('[new] %s compiles', (_label, combinator, line) => {
    expect(compileScratch(SCRATCH_PROJECT, sourceOf(combinator, line)).status).toBe(0);
  });

  it.each(INVALID_ROWS)('[new] %s is a compile error', (_label, combinator, line) => {
    expect(compileScratch(SCRATCH_PROJECT, sourceOf(combinator, line)).status).not.toBe(0);
  });
});
