import path from 'node:path';
import { unreachable } from '@better-effect/core';
import { afterEach, describe, expect, it } from '@rstest/core';
import { isTypeOnly } from '../lint-api-symbols.ts';
import { ENTRY, apiOf, lines } from './support/lint-api-casing.ts';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';

const TYPES = lines(
  'export interface Shape {',
  '  readonly size: number;',
  '}',
  'export const make = 1;',
);

function typeOnlyOf(files: Readonly<Record<string, string>>, name: string): boolean {
  const root = createFixtureRoot({ demo: { files } });
  const { program } = apiOf(root);
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(path.join(root, ENTRY));
  const moduleSymbol = source === undefined ? undefined : checker.getSymbolAtLocation(source);
  const exported =
    moduleSymbol === undefined
      ? undefined
      : checker.getExportsOfModule(moduleSymbol).find((symbol) => symbol.name === name);
  return exported === undefined
    ? unreachable(`${ENTRY} has no export ${name}`)
    : isTypeOnly(checker, exported);
}

describe('type-only reading of re-exports', () => {
  afterEach(() => {
    removeFixtureRoots();
  });

  it('[LS-01] [regression] a type-only re-export is type only on the first, middle or last hop (valid)', () => {
    const first = typeOnlyOf(
      { 'src/index.ts': lines("export type { Shape } from './types.ts';"), 'src/types.ts': TYPES },
      'Shape',
    );
    const middle = typeOnlyOf(
      {
        'src/index.ts': lines("export { Shape } from './mid.ts';"),
        'src/mid.ts': lines("export type { Shape } from './leaf.ts';"),
        'src/leaf.ts': lines("export { Shape } from './types.ts';"),
        'src/types.ts': TYPES,
      },
      'Shape',
    );
    const last = typeOnlyOf(
      {
        'src/index.ts': lines("export { Shape } from './mid.ts';"),
        'src/mid.ts': lines("export { Shape } from './leaf.ts';"),
        'src/leaf.ts': lines("export type { Shape } from './types.ts';"),
        'src/types.ts': TYPES,
      },
      'Shape',
    );
    expect([first, middle, last]).toStrictEqual([true, true, true]);
  });

  it('[LS-02] [regression] a value re-export, also through two hops, is not type only (invalid)', () => {
    const direct = typeOnlyOf(
      { 'src/index.ts': lines("export { make } from './types.ts';"), 'src/types.ts': TYPES },
      'make',
    );
    const twoHops = typeOnlyOf(
      {
        'src/index.ts': lines("export { make } from './mid.ts';"),
        'src/mid.ts': lines("export { make } from './types.ts';"),
        'src/types.ts': TYPES,
      },
      'make',
    );
    const own = typeOnlyOf({ 'src/index.ts': lines('export const own = 1;') }, 'own');
    expect([direct, twoHops, own]).toStrictEqual([false, false, false]);
  });

  it('[LS-03] [regression] two modules that re-export each other end the walk and give false (exceptional)', () => {
    const cycle = typeOnlyOf(
      {
        'src/index.ts': lines("export { Loop } from './left.ts';"),
        'src/left.ts': lines("export { Loop } from './right.ts';"),
        'src/right.ts': lines("export { Loop } from './left.ts';"),
      },
      'Loop',
    );
    expect(cycle).toBe(false);
  });
});
