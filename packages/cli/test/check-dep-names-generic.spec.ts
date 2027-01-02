import { afterAll, describe, expect, it } from '@rstest/core';
import { check, formatFinding } from '../src/check.ts';
import { DEP_NAMES_RULE, checkDepNames } from '../src/check/dep-names.ts';
import { sqlTemplate } from '../src/templates/sql.ts';
import type { CheckFinding } from '../src/types.ts';
import {
  cleanupProjects,
  linkWorkspace,
  makeProject,
  projectInfo,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';
import { PACKAGES_STYLE } from './support/templates-sql-cases.ts';
import { guardText, textOf } from './support/templates-transaction-fixture.ts';

const TSCONFIG = JSON.stringify({
  compilerOptions: {
    target: 'es2023',
    module: 'nodenext',
    moduleResolution: 'nodenext',
    types: [],
    strict: true,
    noEmit: true,
    allowImportingTsExtensions: true,
    skipLibCheck: true,
  },
  include: ['**/*.ts'],
  exclude: ['node_modules'],
});

const PACKAGE = JSON.stringify({ name: 'fixture' });

const HEAD = "import { op } from '@better-effect/core';";

const QUERY = '{ query(sql: string): number }';
const FIND = '{ find(id: string): string }';
const CACHE = '{ get(): string }';

const BOX = 'interface Box<Value> { open(value: Value): void }';

const CONCRETE_APP_DB = [
  HEAD,
  "import type { KyselyDatabase } from '../airlocks/kysely.ts';",
  'interface AppDb extends KyselyDatabase<AppDb> { readonly query: (sql: string) => number }',
  "export const app = op<{ deps: { readonly db: AppDb } }>('app')(async () => 1);",
  '',
].join('\n');

function concrete(name: string, deps: string): string {
  return [HEAD, `export const ${name} = op<{ deps: ${deps} }>('${name}')(async () => 1);`, ''].join(
    '\n',
  );
}

function generic(parameters: string, spec: string, extra = ''): string {
  return [
    HEAD,
    extra,
    `export function generic<${parameters}>() {`,
    `  return op<${spec}>('generic')(async () => 1);`,
    '}',
    '',
  ].join('\n');
}

async function run(files: Readonly<Record<string, string>>): Promise<readonly CheckFinding[]> {
  const dir = await makeProject({ 'tsconfig.json': TSCONFIG, 'package.json': PACKAGE, ...files });
  return checkDepNames(await projectInfo(dir), realPorts);
}

const TEMPLATE_FILES = {
  'package.json': '{"type":"module"}',
  'airlocks/sql-failures.ts': sqlTemplate('sql-failures').text(PACKAGES_STYLE),
};

async function runTemplates(
  files: Readonly<Record<string, string>>,
): Promise<readonly CheckFinding[]> {
  const dir = await makeProject({
    ...TEMPLATE_FILES,
    'airlocks/transaction-guard.ts': guardText(),
    ...files,
  });
  await linkWorkspace(dir, ['core']);
  return checkDepNames(await projectInfo(dir), realPorts);
}

afterAll(cleanupProjects);

describe('generic deps in the dep-name check', () => {
  it(
    '[GDN-01] a constrained generic deps parameter is not a declaration next to a concrete db',
    async () => {
      const found = await run({
        'src/generic.ts': generic(
          `R extends { readonly db: ${FIND} }`,
          '{ deps: R; errors: never }',
        ),
        'src/app.ts': concrete('app', `{ db: ${QUERY} }`),
      });
      expect(found).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[GDN-02] [regression] an unconstrained generic deps parameter gives no finding and does not throw',
    async () => {
      const found = await run({
        'src/generic.ts': generic('R', '{ deps: R; errors: never }'),
        'src/app.ts': concrete('app', `{ db: ${QUERY} }`),
      });
      expect(found).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[GDN-03] the generated Kysely transaction file next to a concrete db gives no finding',
    async () => {
      const found = await runTemplates({
        'airlocks/kysely.ts': textOf('kysely'),
        'src/app.ts': CONCRETE_APP_DB,
      });
      expect(found).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[GDN-04] the generated Kysely and Drizzle transaction files together give no finding',
    async () => {
      const found = await runTemplates({
        'airlocks/kysely.ts': textOf('kysely'),
        'airlocks/drizzle.ts': textOf('drizzle'),
      });
      expect(found).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[GDN-05] two conflicting concrete dbs give one finding that names only the concrete places',
    async () => {
      const found = await run({
        'src/generic.ts': generic(
          `R extends { readonly db: ${QUERY} }`,
          '{ deps: R; errors: never }',
        ),
        'src/a.ts': concrete('a', `{ db: ${QUERY} }`),
        'src/b.ts': concrete('b', `{ db: ${FIND} }`),
      });
      expect(found).toHaveLength(1);
      const [finding] = found;
      expect(finding?.rule).toBe(DEP_NAMES_RULE);
      const text = finding === undefined ? '' : formatFinding(finding);
      expect(text).toContain('src/a.ts');
      expect(text).toContain('src/b.ts');
      expect(text).not.toContain('src/generic.ts');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[GDN-06] an intersection with a generic part counts the concrete member and not the generic part',
    async () => {
      const found = await run({
        'src/generic.ts': generic(
          `R extends { readonly db: ${QUERY} }`,
          `{ deps: R & { cache: ${CACHE} }; errors: never }`,
        ),
        'src/app.ts': concrete('app', `{ db: ${FIND}; cache: number }`),
      });
      expect(found).toHaveLength(1);
      const [finding] = found;
      expect(finding?.rule).toBe(DEP_NAMES_RULE);
      const text = finding === undefined ? '' : formatFinding(finding);
      expect(text).toContain('`cache`');
      expect(text).not.toContain('`db`');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[GDN-07] an intersection with a generic part and an equal concrete member is silent',
    async () => {
      const found = await run({
        'src/generic.ts': generic(
          `R extends { readonly db: ${QUERY} }`,
          `{ deps: R & { cache: ${CACHE} }; errors: never }`,
        ),
        'src/app.ts': concrete('app', `{ db: ${FIND}; cache: ${CACHE} }`),
      });
      expect(found).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[GDN-08] an indexed access of a type parameter is not a declaration',
    async () => {
      const found = await run({
        'src/generic.ts': generic(
          `R extends { readonly db: ${QUERY} }`,
          "{ deps: { db: R['db'] }; errors: never }",
        ),
        'src/app.ts': concrete('app', `{ db: ${FIND} }`),
      });
      expect(found).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[GDN-09] a type that takes the type parameter as an argument is not a declaration',
    async () => {
      const found = await run({
        'src/generic.ts': generic(
          `R extends ${QUERY}`,
          '{ deps: { db: Box<R> }; errors: never }',
          BOX,
        ),
        'src/app.ts': concrete('app', `{ db: ${FIND} }`),
      });
      expect(found).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[GDN-10] a spec that is itself a type parameter is not read through its constraint',
    async () => {
      const found = await run({
        'src/generic.ts': generic('S extends { deps: { db: string } }', 'S'),
        'src/app.ts': concrete('app', '{ db: number }'),
      });
      expect(found).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[GDN-11] the whole check reports no dep-name finding for a generic deps parameter next to a concrete db',
    async () => {
      const dir = await makeProject({
        'tsconfig.json': TSCONFIG,
        'package.json': PACKAGE,
        'src/generic.ts': generic(
          `R extends { readonly db: ${FIND} }`,
          '{ deps: R; errors: never }',
        ),
        'src/app.ts': concrete('app', `{ db: ${QUERY} }`),
      });
      const whole = await valueOfOp(
        check(await projectInfo(dir), { strict: false, json: false }, realPorts),
      );
      expect(whole.findings.filter((finding) => finding.rule === DEP_NAMES_RULE)).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[GDN-12] [regression] a concrete type argument still counts as a declaration',
    async () => {
      const boxed = [
        HEAD,
        BOX,
        "export const a = op<{ deps: { db: Box<AppDb> } }>('a')(async () => 1);",
        '',
      ];
      const found = await run({
        'src/a.ts': ['interface AppDb { readonly name: string }', ...boxed].join('\n'),
        'src/b.ts': concrete('b', `{ db: ${QUERY} }`),
      });
      expect(found).toHaveLength(1);
      expect(found[0]?.rule).toBe(DEP_NAMES_RULE);
      expect(found[0]?.message).toBe(
        'The dep `db` is declared with different types in one package: ' +
          '`Box<AppDb>` at src/a.ts:4, ' +
          '`{ query(sql: string): number; }` at src/b.ts:2, ' +
          'so one `wire` map cannot serve all of them and a reader cannot trust the name. ' +
          'Fix: rename one of the deps in its `deps` object so each name has one type',
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[GDN-13] [regression] two concrete ops with the same name and different types still give one finding',
    async () => {
      const found = await run({
        'src/a.ts': concrete('a', `{ db: ${QUERY} }`),
        'src/b.ts': concrete('b', `{ db: ${FIND} }`),
      });
      expect(found).toHaveLength(1);
      expect(found[0]?.rule).toBe(DEP_NAMES_RULE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[GDN-14] [regression] a generic file with no concrete op gives no finding',
    async () => {
      const found = await run({
        'src/generic.ts': generic(
          `R extends { readonly db: ${QUERY} }`,
          '{ deps: R; errors: never }',
        ),
      });
      expect(found).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
