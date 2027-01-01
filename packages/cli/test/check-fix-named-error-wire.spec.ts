import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { CORE_PACKAGE, diagnosticsOf, generate } from './support/named-error-fixtures.ts';
import {
  FIXTURE_TSCONFIG,
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  linkWorkspace,
  makeProject,
  writeTree,
} from './support/project.ts';

afterAll(cleanupProjects);

const FILE = 'src/app.ts';
const CREATION = "new Missing({ id: 'db' })";
const WIRE_IMPORT = "import { wire } from '@better-effect/wire';";
const CONTEXT_IMPORT = "import type { FactoryContext } from '@better-effect/wire';";
const KIT_CONTEXT_IMPORT = "import type { FactoryContext } from './kit.ts';";
const CORE_IMPORT = "import { NamedError } from '@better-effect/core';";
const inKit = (source: string): string =>
  source
    .replaceAll("'@better-effect/core'", "'@better-effect/kit/core'")
    .replaceAll("'@better-effect/wire'", "'@better-effect/kit/wire'");
const MISSING_CLASS = "class Missing extends NamedError('Missing')<{ id: string }> {}";
const KIT_MODULE =
  "export { wire } from '@better-effect/wire';\nexport type { FactoryContext } from '@better-effect/wire';\n";

const factory = (parameter: string, body: string, contextImport = CONTEXT_IMPORT): string =>
  [
    WIRE_IMPORT,
    contextImport,
    'export const app = wire({',
    `  config: (_deps: object, ${parameter}: FactoryContext<Missing>) => ${body},`,
    '});',
    '',
  ].join('\n');

const withClass = (source: string, lastImport = CONTEXT_IMPORT): string =>
  source
    .replace(lastImport, `${lastImport}\n${CORE_IMPORT}`)
    .replace('export const app', `${MISSING_CLASS}\n\nexport const app`);

const FAIL_ROWS: readonly (readonly [string, string])[] = [
  ['a destructured fail', factory('{ fail }', `fail(${CREATION})`)],
  ['fail read from the context', factory('context', `context.fail(${CREATION})`)],
  ['a renamed fail', factory('{ fail: reject }', `reject(${CREATION})`)],
  [
    'a fail bound to a name',
    factory('context', `{ const bail = context.fail; return bail(${CREATION}); }`),
  ],
];

const MIXED_SOURCE = [
  "import { op } from '@better-effect/core';",
  WIRE_IMPORT,
  CONTEXT_IMPORT,
  `export const find = op<{ errors: Missing }>('find')(async (c) => c.fail(${CREATION}));`,
  '',
  'export const app = wire({',
  '  config: (_deps: object, { fail }: FactoryContext<Gone>) => fail(new Gone()),',
  '});',
  '',
].join('\n');

const MIXED_TEXT = MIXED_SOURCE.replace('{ op }', '{ NamedError, op }')
  .replace('export const find', `${MISSING_CLASS}\n\nexport const find`)
  .replace('export const app', "class Gone extends NamedError('Gone') {}\n\nexport const app");

const OTHER_ROWS: readonly (readonly [string, string])[] = [
  [
    'a local interface with the same name',
    [
      WIRE_IMPORT,
      'interface FactoryContext { fail(error: unknown): never }',
      `export const bail = (context: FactoryContext): never => context.fail(${CREATION});`,
      'export const app = wire({});',
      '',
    ].join('\n'),
  ],
  [
    'a logger called in a factory',
    [
      WIRE_IMPORT,
      'const logger = { fail: (error: unknown): never => { throw error; } };',
      `export const app = wire({ config: () => logger.fail(${CREATION}) });`,
      '',
    ].join('\n'),
  ],
];

const ONE_MODULE_FILES: Readonly<Record<string, string>> = {
  'tsconfig.base.json': FIXTURE_TSCONFIG,
  'tsconfig.json': JSON.stringify({
    extends: './tsconfig.base.json',
    compilerOptions: {
      paths: {
        '@better-effect/core': ['./src/barrel.ts'],
        '@better-effect/wire': ['./src/barrel.ts'],
      },
    },
  }),
  'src/barrel.ts': [
    "export * from '../node_modules/@better-effect/core/src/index.ts';",
    "export { wire } from '../node_modules/@better-effect/wire/src/index.ts';",
    "export type { FactoryContext } from '../node_modules/@better-effect/wire/src/index.ts';",
    '',
  ].join('\n'),
};

const FACTORY_SOURCE = factory('{ fail }', `fail(${CREATION})`);

const ONE_MODULE_ROWS: readonly (readonly [string, string, string])[] = [
  ['a factory', FACTORY_SOURCE, withClass(FACTORY_SOURCE)],
  ['an op and a factory', MIXED_SOURCE, MIXED_TEXT],
];

async function wireProject(
  files: Readonly<Record<string, string>>,
  linked: readonly string[] = ['core', 'wire'],
): Promise<string> {
  const dir = await makeProject({ 'package.json': CORE_PACKAGE, ...files });
  await linkWorkspace(dir, linked);
  return dir;
}

async function expectCompiledEdit(dir: string, text: string): Promise<void> {
  expect(await generate(dir)).toStrictEqual(new Map([[FILE, text]]));
  await writeTree(dir, { [FILE]: text });
  expect(diagnosticsOf(dir, FILE)).toStrictEqual([]);
  expect(await generate(dir)).toStrictEqual(new Map());
}

describe(
  'check --fix missing named error generator in a wire factory',
  () => {
    it.each(FAIL_ROWS)('[WF-01] %s gets the class and the core import', async (_, source) => {
      await expectCompiledEdit(await wireProject({ [FILE]: source }), withClass(source));
    });

    it('[WF-02] a context imported through another module gets the class', async () => {
      const source = factory('{ fail }', `fail(${CREATION})`, KIT_CONTEXT_IMPORT);
      const dir = await wireProject({ 'src/kit.ts': KIT_MODULE, [FILE]: source });
      await expectCompiledEdit(dir, withClass(source, KIT_CONTEXT_IMPORT));
    });

    it('[WF-03] an op and a factory in one file each get their class', async () => {
      await expectCompiledEdit(await wireProject({ [FILE]: MIXED_SOURCE }), MIXED_TEXT);
    });

    it.each(OTHER_ROWS)('[WF-04] %s edits nothing [regression]', async (_, source) => {
      const dir = await wireProject({ [FILE]: source });
      expect(await generate(dir)).toStrictEqual(new Map());
    });

    it('[WF-05] [regression] a project that cannot resolve core gets no edit', async () => {
      const dir = await wireProject({ [FILE]: FACTORY_SOURCE }, ['wire']);
      await rm(join(dir, 'node_modules', '@better-effect', 'kit'), { force: true });
      expect(await generate(dir)).toStrictEqual(new Map());
    });

    it.each(ONE_MODULE_ROWS)(
      '[WF-06] %s gets each class when core and wire resolve to one module @DL-165',
      async (_, source, text) => {
        const dir = await wireProject({ ...ONE_MODULE_FILES, [FILE]: source });
        await expectCompiledEdit(dir, text);
      },
    );

    it('[WF-07] a kit-only wire factory gets its class and kit/core import', async () => {
      const source = inKit(FACTORY_SOURCE);
      const dir = await wireProject({ [FILE]: source }, []);
      await expectCompiledEdit(dir, inKit(withClass(FACTORY_SOURCE)));
    });

    it('[WF-08] kit/core supplies NamedError when only wire and kit are linked', async () => {
      const dir = await wireProject({ [FILE]: FACTORY_SOURCE }, ['wire']);
      const expected = withClass(FACTORY_SOURCE).replace(
        CORE_IMPORT,
        "import { NamedError } from '@better-effect/kit/core';",
      );
      await expectCompiledEdit(dir, expected);
    });
  },
  PIPELINE_TEST_TIMEOUT_MS,
);
