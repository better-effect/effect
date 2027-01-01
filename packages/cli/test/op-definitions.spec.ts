import { describe, expect, it } from '@rstest/core';
import { definesOp } from '../src/op-definitions.ts';

const FILE = 'src/a.ts';
const CORE = "import { op } from '@better-effect/core';\n";
const LOAD = "export const load = op('load')(async () => 1);\n";

const defines = (text: string, fileName: string = FILE): boolean => definesOp(text, fileName);

describe('definesOp', () => {
  it('[SN-14] a TSX file whose op body returns JSX defines an op', () => {
    const text = `${CORE}export const view = op('view')(() => <div />);\n`;
    expect(defines(text, 'src/view.tsx')).toBe(true);
  });

  it('[SN-14] a .ts file with an angle-bracket assertion next to an op defines an op', () => {
    const text = `${CORE}declare const value: unknown;\nconst n = <number>value;\n${LOAD}`;
    expect(defines(text)).toBe(true);
  });

  it('[SN-03] a named import of op from core counts', () => {
    expect(defines(`${CORE}${LOAD}`)).toBe(true);
  });

  it('[SN-03] an aliased import is followed to its local name', () => {
    const text =
      "import { op as define } from '@better-effect/core';\nexport const load = define('load')(async () => 1);\n";
    expect(defines(text)).toBe(true);
  });

  it('[SN-03] [regression] the core subpath of the kit package counts', () => {
    expect(defines(`import { op } from '@better-effect/kit/core';\n${LOAD}`)).toBe(true);
  });

  it('[SN-03] [regression] the root of the kit package is not a source of op', () => {
    expect(defines(`import { op } from '@better-effect/kit';\n${LOAD}`)).toBe(false);
  });

  it('[SN-04] a text with no import defines no op', () => {
    expect(defines(LOAD)).toBe(false);
  });

  it('[SN-06] naming op without calling it defines no op', () => {
    expect(defines(`${CORE}export { op };\nexport type Define = typeof op;\n`)).toBe(false);
  });

  it('[SN-06] a type-only import clause binds no runtime op', () => {
    expect(defines(`import type { op } from '@better-effect/core';\n${LOAD}`)).toBe(false);
  });

  it('[SN-06] a type-only specifier binds no runtime op', () => {
    expect(defines(`import { type op } from '@better-effect/core';\n${LOAD}`)).toBe(false);
  });

  it('[SN-07] a function named op declared in the file is not the op of core', () => {
    const text = `declare function op(name: string): (body: () => number) => number;\n${LOAD}`;
    expect(defines(text)).toBe(false);
  });

  it('[SN-07] an op imported from another module does not count', () => {
    expect(defines(`import { op } from './local.ts';\n${LOAD}`)).toBe(false);
  });

  it('[SN-07] the exported name does not count when the import is aliased', () => {
    const text = `import { op as define } from '@better-effect/core';\nexport { define };\n${LOAD}`;
    expect(defines(text)).toBe(false);
  });

  it.each([
    ['a function parameter', "function f(op) {\n  return op('x')(() => 1);\n}\n"],
    ['an arrow parameter', "const f = (op) => op('x')(() => 1);\n"],
    ['a destructured parameter', "function f({ op }) {\n  return op('x')(() => 1);\n}\n"],
    ['a local constant', "function f() {\n  const op = make();\n  return op('x')(() => 1);\n}\n"],
    ['a block constant', "{\n  const op = make();\n  op('x')(() => 1);\n}\n"],
    ['a local function', "function f() {\n  function op() {}\n  return op('x')(() => 1);\n}\n"],
    ['a local class', "function f() {\n  class op {}\n  return op('x')(() => 1);\n}\n"],
    ['a catch binding', "try {\n  run();\n} catch (op) {\n  op('x')(() => 1);\n}\n"],
  ])('[SN-07] %s named op hides the import where it is called', (_, body) => {
    expect(defines(`${CORE}${body}`)).toBe(false);
  });

  it('[SN-07] a shadow in another scope does not hide an op defined at module level', () => {
    const text = `${CORE}export function other(op: number): number {\n  return op;\n}\n${LOAD}`;
    expect(defines(text)).toBe(true);
  });

  it('[SN-09] a text with a syntax error defines no op, even when a recovered tree holds the call', () => {
    expect(defines(`${CORE}export const load = op('load')(async () => {\n`)).toBe(false);
  });

  it('[SN-09] the same text completed defines an op', () => {
    expect(defines(`${CORE}export const load = op('load')(async () => {\n});\n`)).toBe(true);
  });

  it.each([
    ['assigned to a constant', "export const builder = op('load');\n"],
    ['written as a statement', "op('load');\n"],
  ])('[SN-13] a builder that is never applied, %s, defines no op', (_, body) => {
    expect(defines(`${CORE}${body}`)).toBe(false);
  });

  it('[SN-13] a builder applied to a body defines an op', () => {
    expect(defines(`${CORE}const load = op('load')(async () => 1);\n`)).toBe(true);
  });
});
