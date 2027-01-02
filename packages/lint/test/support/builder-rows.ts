import type { InvalidCase } from '../harness.ts';
import { report } from './cases.ts';

export interface BuilderRow {
  readonly title: string;
  readonly code: string;
  readonly output: string;
}

type Frame = (value: string) => string;

const SPEC = '{ errors: Boom; deps: { db: Db } }';
const CORE = "import { op } from '@better-effect/core';";
const KIT = "import { op as make } from '@better-effect/kit/core';";
const BOTH = `${CORE}\n${KIT}`;

const inner = (builder: string): string => `${builder}<${SPEC}>('inner')(async () => 1)`;

const before = (builder: string, head = 'function* ()'): string =>
  `Effect.fn('outer')(${head} { return yield* ${inner(builder)}; })`;

const after = (builder: string, yielded = builder, params = '()'): string =>
  `${params} => ${builder}<${SPEC}>('outer')(async ({ use }) => { return await use(${inner(yielded)}); })`;

function row(title: string, frame: Frame, from: string, to: string): BuilderRow {
  const source = (value: string): string => `import { Effect } from 'effect';\n${frame(value)}`;
  return { title, code: source(from), output: source(to) };
}

const asConst =
  (header: string): Frame =>
  (value) =>
    `${header}\nconst outer = ${value};`;

const inBuild =
  (open: string, header = CORE): Frame =>
  (value) =>
    `${header}\nfunction build${open} const outer = ${value}; return outer; }`;

const asDefault =
  (local: string, header = CORE): Frame =>
  (value) =>
    `${header}\nfunction build(f = ${value}) { ${local} return f; }`;

const asNestedDefault =
  (local: string, header = CORE): Frame =>
  (value) =>
    `${header}\nfunction build(g = (f = ${value}) => f) { ${local} return g; }`;

const withType = (text: string): string => text.replace('return', 'type op = string; return');

export const TYPE_ROWS: readonly BuilderRow[] = [
  row('a type alias', inBuild('() { type op = string;'), before('op'), after('op')),
  row('an interface', inBuild('() { interface op { a: 1 }'), before('op'), after('op')),
  row('a type parameter', inBuild('<op>() {'), before('op'), after('op')),
  row(
    'an interface before the import',
    asConst(`interface op { a: 1 }\n${CORE}`),
    before('op'),
    after('op'),
  ),
  row(
    'an interface after the import',
    asConst(`${CORE}\ninterface op { a: 1 }`),
    before('op'),
    after('op'),
  ),
  row(
    'a type with the name of the kit import',
    inBuild('() { type make = string;', KIT),
    before('make'),
    after('make'),
  ),
  row('a type inside the generator', asConst(CORE), withType(before('op')), withType(after('op'))),
];

const PATTERN = '({ op }: Input)';
const DEFAULTED = '(op = 1)';

export const BINDING_ROWS: readonly BuilderRow[] = [
  row(
    'the dropped name of the generator',
    asConst(CORE),
    before('opOp', 'function* op()'),
    after('op', 'opOp'),
  ),
  row('a const behind a default', asDefault('const op = 1;'), before('op'), after('op')),
  row(
    'a const behind a default with two builders',
    asDefault('const op = 1;', BOTH),
    before('make'),
    after('op', 'make'),
  ),
  row(
    'a const behind a nested default',
    asNestedDefault('const op = 1;'),
    before('op'),
    after('op'),
  ),
  row('a var behind a nested default', asNestedDefault('var op = 1;'), before('op'), after('op')),
  row(
    'a const behind a nested default with two builders',
    asNestedDefault('const op = 1;', BOTH),
    before('make'),
    after('op', 'make'),
  ),
  row(
    'a destructured parameter',
    asConst(BOTH),
    before('make', `function* ${PATTERN}`),
    after('make', 'make', PATTERN),
  ),
  row(
    'a parameter with a default',
    asConst(BOTH),
    before('make', `function* ${DEFAULTED}`),
    after('make', 'make', DEFAULTED),
  ),
];

function classRow(title: string, alias: string, body: Frame, builder = 'use'): BuilderRow {
  const from = `Effect.fn('outer')(function* () { ${body(`yield* ${inner(builder)}`)} })`;
  const to = `() => ${builder}<${SPEC}>('outer')(async ({ use: ${alias} }) => { ${body(`await ${alias}(${inner(builder)})`)} })`;
  return row(title, asConst(`import { op as ${builder} } from '@better-effect/core';`), from, to);
}

const keyed =
  (name: string, member = '', rest = '() {}'): Frame =>
  (value) =>
    `return class ${name} { ${member}[${value}]${rest} };`;

export const CLASS_ROWS: readonly BuilderRow[] = [
  classRow('a class with a method key', 'ctxUse2', keyed('ctxUse')),
  classRow('a class with a static method key', 'ctxUse2', keyed('ctxUse', 'static ')),
  classRow('a class with a field key', 'ctxUse2', keyed('ctxUse', '', ' = 1;')),
  classRow(
    'a class with a base',
    'ctxUse2',
    (value) => `return class ctxUse extends (${value}) {};`,
  ),
  classRow('a class named use', 'ctxUse', keyed('use'), 'make'),
  classRow(
    'a class beside a taken alias',
    'ctxUse3',
    (value) => `const ctxUse = 1; ${keyed('ctxUse2')(value)}`,
  ),
  classRow(
    'a class inside the base of a declared class',
    'ctxUse2',
    (value) => `class Box extends (class ctxUse { [${value}]() {} }) {} return Box;`,
  ),
];

export const rewrittenRow = (tag: string, { title, code, output }: BuilderRow): InvalidCase => ({
  name: `${tag} ${title}`,
  filename: 'src/sample.ts',
  code,
  errors: [report('autoGen')],
  output,
});
