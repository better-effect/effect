import { afterAll, describe, expect, it } from '@rstest/core';
import {
  FIND_SOURCE,
  coreProject,
  diagnosticsOf,
  generate,
} from './support/named-error-fixtures.ts';
import {
  FIXTURE_TSCONFIG,
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  writeTree,
} from './support/project.ts';

afterAll(cleanupProjects);

const NAMED_ERROR_IMPORT = "import { NamedError, op } from '@better-effect/core';";
const OP_IMPORT = "import { op } from '@better-effect/core';";

const NE01_CLASS = "class NotFound extends NamedError('NotFound')<{ id: string }> {}";
const NE01_TEXT = FIND_SOURCE.replace(OP_IMPORT, `${NAMED_ERROR_IMPORT}\n${NE01_CLASS}\n`);

const OTHER_SOURCE = [
  'export interface Hidden {',
  '  a: number;',
  '}',
  '',
  'export function make(): Hidden {',
  '  return { a: 1 };',
  '}',
  '',
].join('\n');

const META_SOURCE = [
  OP_IMPORT,
  "import { make } from './other.ts';",
  "export const find = op<{ errors: Invalid }>('find')(async (c) => {",
  '  const meta = make();',
  "  return c.fail(new Invalid({ field: 'email', count: 3, at: new Date(), tags: ['a'], ok: true, nested: { a: 1 }, 'data-id': 7, meta, missing }));",
  '});',
  '',
].join('\n');

const META_CLASS =
  "class Invalid extends NamedError('Invalid')<{ field: string; count: number; at: Date; tags: string[]; ok: boolean; nested: { a: number; }; 'data-id': number; meta: unknown; missing: unknown }> {}";

const META_TEXT = META_SOURCE.replace(
  'export const find',
  `${META_CLASS}\n\nexport const find`,
).replace(OP_IMPORT, NAMED_ERROR_IMPORT);

const GONE_SOURCE = [
  NAMED_ERROR_IMPORT,
  "export const leave = op<{ errors: Gone }>('leave')(async (c) => {",
  '  return c.fail(new Gone());',
  '});',
  '',
].join('\n');

const GONE_TEXT = GONE_SOURCE.replace(
  'export const leave',
  "class Gone extends NamedError('Gone') {}\n\nexport const leave",
);

const KIT_MODULE = "export { op } from '@better-effect/core';\n";

const KIT_SOURCE = [
  "import { op } from './kit.ts';",
  "export const find = op<{ errors: NotFound }>('find')(async (c) => {",
  "  const id = 'user-1';",
  '  return c.fail(new NotFound({ id }));',
  '});',
  '',
].join('\n');

const KIT_TEXT = KIT_SOURCE.replace(
  "import { op } from './kit.ts';",
  `import { op } from './kit.ts';\nimport { NamedError } from '@better-effect/core';\n${NE01_CLASS}\n`,
);

const OP_CONTEXT_SOURCE = [
  "import type { OpContext } from '@better-effect/core';",
  'async function bail(c: OpContext<Gone, object>): Promise<never> {',
  '  return c.fail(new Gone());',
  '}',
  '',
].join('\n');

const OP_CONTEXT_TEXT = OP_CONTEXT_SOURCE.replace(
  "import type { OpContext } from '@better-effect/core';",
  `import type { OpContext } from '@better-effect/core';\nimport { NamedError } from '@better-effect/core';\nclass Gone extends NamedError('Gone') {}\n`,
);

const TWO_USES_SOURCE = [
  OP_IMPORT,
  "export const a = op<{ errors: NotFound }>('a')(async (c) => {",
  "  return c.fail(new NotFound({ id: 'x' }));",
  '});',
  '',
  "export const b = op<{ errors: NotFound | Expired }>('b')(async (c) => {",
  '  if (Date.now() < 0) return c.fail(new Expired({ at: 1 }));',
  "  return c.fail(new NotFound({ id: 'y', at: 1 }));",
  '});',
  '',
].join('\n');

const TWO_USES_TEXT = TWO_USES_SOURCE.replace(
  OP_IMPORT,
  `${NAMED_ERROR_IMPORT}\n${NE01_CLASS}\n`,
).replace(
  'export const b',
  "class Expired extends NamedError('Expired')<{ at: number }> {}\n\nexport const b",
);

const ALIASED_SOURCE = [
  OP_IMPORT,
  "export const drop = op<{ errors: Aliased }>('drop')(",
  '  async ({ fail: reject }) => reject(new Aliased()),',
  ');',
  '',
].join('\n');

const ALIASED_TEXT = ALIASED_SOURCE.replace(
  OP_IMPORT,
  `${NAMED_ERROR_IMPORT}\nclass Aliased extends NamedError('Aliased') {}\n`,
);

const BOUND_SOURCE = [
  OP_IMPORT,
  "export const take = op<{ errors: Bound }>('take')(async (c) => {",
  '  const bail = c.fail;',
  '  return bail(new Bound());',
  '});',
  '',
].join('\n');

const BOUND_TEXT = BOUND_SOURCE.replace(
  OP_IMPORT,
  `${NAMED_ERROR_IMPORT}\nclass Bound extends NamedError('Bound') {}\n`,
);

const LOCAL_FAIL_SOURCE = [
  'class Logged {}',
  '',
  'function fail(error: unknown): never { throw error; }',
  '',
  'export const run = (): never => fail(new Logged());',
  '',
].join('\n');

const LOGGER_FAIL_SOURCE = [
  'class Logged {}',
  '',
  'const logger = { fail: (error: unknown): never => { throw error; } };',
  '',
  'export const run = (): never => logger.fail(new Logged());',
  '',
].join('\n');

const SHADOWED_FAIL_SOURCE = [
  OP_IMPORT,
  '',
  "export const find = op<{ errors: never }>('find')(",
  '  async ({ fail }) => {',
  '    const use = (fail: (error: unknown) => never): never => fail(new Shadowed());',
  '    return use(fail);',
  '  },',
  ');',
  '',
].join('\n');

const UNUSED_NEW_SOURCE = [
  'export function run(): void {',
  '  const e = new Unused();',
  '  return void e;',
  '}',
  '',
].join('\n');

const opBody = (call: string, errors = 'never'): string =>
  [
    `export const find = op<{ errors: ${errors} }>('find')(async (c) => {`,
    `  return ${call};`,
    '});',
    '',
  ].join('\n');

const opWith = (call: string, errors = 'never'): string =>
  [OP_IMPORT, '', opBody(call, errors)].join('\n');

const goneBody = (head: readonly string[]): string =>
  [...head, '', opBody('c.fail(new Gone())', 'Gone')].join('\n');

const ERRORS_MODULE = [
  "import { NamedError } from '@better-effect/core';",
  '',
  "export class NotFound extends NamedError('NotFound')<{ id: string }> {}",
  '',
].join('\n');

const LATE_CLASS_SOURCE = [
  NAMED_ERROR_IMPORT,
  '',
  opBody("c.fail(new NotFound({ id: 'x' }))", 'NotFound'),
  NE01_CLASS,
  '',
].join('\n');

const IMPORTED_CLASS_SOURCE = [
  OP_IMPORT,
  "import { NotFound } from './errors.ts';",
  '',
  opBody("c.fail(new NotFound({ id: 'x' }))", 'NotFound'),
].join('\n');

const MEMBER_CLASS_SOURCE = [
  OP_IMPORT,
  "import * as errors from './errors.ts';",
  '',
  opBody('c.fail(new errors.NotFound())'),
].join('\n');

const TYPE_ONLY_SOURCE = [
  OP_IMPORT,
  '',
  'interface NotFound {',
  '  x: 1;',
  '}',
  '',
  opBody("c.fail(new NotFound({ id: 'x' }))"),
].join('\n');

const ALLOW_JS_CONFIG = FIXTURE_TSCONFIG.replace('"strict":true', '"strict":true,"allowJs":true');

const JS_OP_SOURCE = [
  OP_IMPORT,
  '',
  "export const leave = op('leave')(async (c) => {",
  '  return c.fail(new Gone());',
  '});',
  '',
].join('\n');

const NOTHING_ROWS: readonly (readonly [string, Readonly<Record<string, string>>])[] = [
  ['a locally declared function fail', { 'src/find.ts': LOCAL_FAIL_SOURCE }],
  ['logger.fail on a local object', { 'src/find.ts': LOGGER_FAIL_SOURCE }],
  ['a shadowing parameter named fail', { 'src/find.ts': SHADOWED_FAIL_SOURCE }],
  ['an unused new expression', { 'src/find.ts': UNUSED_NEW_SOURCE }],
];

const SHAPE_ROWS: readonly (readonly [string, Readonly<Record<string, string>>])[] = [
  ['a class declared later in the file', { 'src/find.ts': LATE_CLASS_SOURCE }],
  [
    'a class imported from another module',
    { 'src/errors.ts': ERRORS_MODULE, 'src/find.ts': IMPORTED_CLASS_SOURCE },
  ],
  ['a name bound as a type only', { 'src/find.ts': TYPE_ONLY_SOURCE }],
  ['a global class', { 'src/find.ts': opWith("c.fail(new TypeError('bad'))") }],
  ['a member class', { 'src/errors.ts': ERRORS_MODULE, 'src/find.ts': MEMBER_CLASS_SOURCE }],
  ['the name NamedError itself', { 'src/find.ts': opWith("c.fail(new NamedError('x'))") }],
  ['a spread argument', { 'src/find.ts': opWith('c.fail(new NotFound({ ...input }))') }],
  ['a non object literal argument', { 'src/find.ts': opWith('c.fail(new NotFound(input))') }],
  ['two arguments', { 'src/find.ts': opWith('c.fail(new NotFound({}, 1))') }],
  ['a computed key', { 'src/find.ts': opWith('c.fail(new NotFound({ [key]: 1 }))') }],
  ['a numeric key', { 'src/find.ts': opWith('c.fail(new NotFound({ 1: 1 }))') }],
  ['a method', { 'src/find.ts': opWith('c.fail(new NotFound({ a() {} }))') }],
  ['a field called name', { 'src/find.ts': opWith("c.fail(new NotFound({ name: 'x' }))") }],
  ['the same key twice', { 'src/find.ts': opWith("c.fail(new NotFound({ a: 1, 'a': 2 }))") }],
  [
    'a script file with no import or export',
    { 'src/script.ts': 'declare const c: { fail(e: unknown): never };\nc.fail(new Gone());\n' },
  ],
  [
    'a .js file in an allowJs project',
    { 'tsconfig.json': ALLOW_JS_CONFIG, 'src/legacy.js': JS_OP_SOURCE },
  ],
];

const TAKEN_ROWS: readonly (readonly [string, Readonly<Record<string, string>>])[] = [
  ['a local binding', { 'src/find.ts': goneBody([OP_IMPORT, '', 'const NamedError = 1;']) }],
  [
    'a type-only named import',
    { 'src/find.ts': goneBody(["import { op, type NamedError } from '@better-effect/core';"]) },
  ],
  [
    'a type-only import line',
    { 'src/find.ts': goneBody(["import type { NamedError } from '@better-effect/core';"]) },
  ],
];

const ALIASED_NAMED_ERROR_SOURCE = goneBody([
  "import { NamedError as Base, op } from '@better-effect/core';",
]);

const ALIASED_NAMED_ERROR_TEXT = ALIASED_NAMED_ERROR_SOURCE.replace(
  "import { NamedError as Base, op } from '@better-effect/core';",
  "import { NamedError, NamedError as Base, op } from '@better-effect/core';",
).replace('export const find', "class Gone extends NamedError('Gone') {}\n\nexport const find");

async function expectOneEdit(dir: string, file: string, text: string): Promise<void> {
  const texts = await generate(dir);
  expect([...texts.keys()]).toStrictEqual([file]);
  expect(texts.get(file)).toBe(text);
}

async function expectCompiledEdit(dir: string, file: string, text: string): Promise<void> {
  await expectOneEdit(dir, file, text);
  await writeTree(dir, { [file]: text });
  expect(diagnosticsOf(dir, file)).toStrictEqual([]);
}

describe(
  'check --fix missing named error generator',
  () => {
    it('[NE-01] a failure whose class is missing gets the class above the op and the core import', async () => {
      const dir = await coreProject({ 'src/find.ts': FIND_SOURCE });
      await expectOneEdit(dir, 'src/find.ts', NE01_TEXT);
      await writeTree(dir, { 'src/find.ts': NE01_TEXT });
      expect(diagnosticsOf(dir, 'src/find.ts')).toStrictEqual([]);
      expect(await generate(dir)).toStrictEqual(new Map());
    });

    it('[NE-02] field types come from the checker, and names the top of the file cannot see become unknown', async () => {
      const dir = await coreProject({ 'src/other.ts': OTHER_SOURCE, 'src/find.ts': META_SOURCE });
      await expectOneEdit(dir, 'src/find.ts', META_TEXT);
      await writeTree(dir, { 'src/find.ts': META_TEXT });
      const diagnostics = diagnosticsOf(dir, 'src/find.ts');
      expect(diagnostics).toHaveLength(1);
      expect(diagnostics[0]?.startsWith('TS18004')).toBe(true);
    });

    it('[NE-03] an existing NamedError import stays and the class has no fields without an argument', async () => {
      const dir = await coreProject({ 'src/find.ts': GONE_SOURCE });
      await expectCompiledEdit(dir, 'src/find.ts', GONE_TEXT);
    });

    it('[NE-04] a file without a core value import gets the NamedError import after the last import', async () => {
      const kit = await coreProject({ 'src/kit.ts': KIT_MODULE, 'src/find.ts': KIT_SOURCE });
      await expectCompiledEdit(kit, 'src/find.ts', KIT_TEXT);
      const types = await coreProject({ 'src/find.ts': OP_CONTEXT_SOURCE });
      await expectCompiledEdit(types, 'src/find.ts', OP_CONTEXT_TEXT);
    });

    it('[NE-05] one class per name, and the first use decides the fields', async () => {
      const dir = await coreProject({ 'src/find.ts': TWO_USES_SOURCE });
      await expectOneEdit(dir, 'src/find.ts', TWO_USES_TEXT);
    });

    it('[NE-06] a rebound or aliased fail of the op still generates the class', async () => {
      const aliased = await coreProject({ 'src/find.ts': ALIASED_SOURCE });
      await expectCompiledEdit(aliased, 'src/find.ts', ALIASED_TEXT);
      const bound = await coreProject({ 'src/find.ts': BOUND_SOURCE });
      await expectCompiledEdit(bound, 'src/find.ts', BOUND_TEXT);
    });

    it.each(NOTHING_ROWS)('[NE-07] %s edits nothing', async (_, files) => {
      const dir = await coreProject(files);
      expect(await generate(dir)).toStrictEqual(new Map());
    });

    it.each(SHAPE_ROWS)('[NE-08] %s edits nothing', async (_, files) => {
      const dir = await coreProject(files);
      expect(await generate(dir)).toStrictEqual(new Map());
    });

    it.each(TAKEN_ROWS)('[NE-09] %s of NamedError leaves the file alone', async (_, files) => {
      const dir = await coreProject(files);
      expect(await generate(dir)).toStrictEqual(new Map());
    });

    it('[NE-09] an aliased core import of NamedError gains a second specifier and compiles', async () => {
      const dir = await coreProject({ 'src/find.ts': ALIASED_NAMED_ERROR_SOURCE });
      await expectCompiledEdit(dir, 'src/find.ts', ALIASED_NAMED_ERROR_TEXT);
    });
  },
  PIPELINE_TEST_TIMEOUT_MS,
);
