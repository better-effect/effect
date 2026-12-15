import { afterAll, describe, expect, it } from '@rstest/core';
import { check, formatFinding } from '../src/check.ts';
import { DEP_NAMES_RULE, checkDepNames } from '../src/check/dep-names.ts';
import type { CheckFinding } from '../src/types.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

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
const OTHER = '{ other(): boolean }';

function opWith(name: string, dep: string, dep2 = ''): string {
  return [
    HEAD,
    `export const ${name} = op<{ deps: { db: ${dep}${dep2} } }>()(async function ${name}() { return 1; });`,
    '',
  ].join('\n');
}

async function run(files: Readonly<Record<string, string>>): Promise<readonly CheckFinding[]> {
  const dir = await makeProject({ 'tsconfig.json': TSCONFIG, 'package.json': PACKAGE, ...files });
  return checkDepNames(await projectInfo(dir), realPorts);
}

afterAll(cleanupProjects);

describe('consistent dep names', () => {
  it(
    '[SP-56] the same name with two types in one package is one finding with both places',
    async () => {
      const files = { 'src/a.ts': opWith('a', QUERY), 'src/b.ts': opWith('b', FIND) };
      const found = await run(files);
      expect(found).toHaveLength(1);
      const [finding] = found;
      expect(finding?.rule).toBe(DEP_NAMES_RULE);
      const text = finding === undefined ? '' : formatFinding(finding);
      expect(text).toContain('db');
      expect(text).toContain('src/a.ts');
      expect(text).toContain('src/b.ts');
      expect(text).toContain('query');
      expect(text).toContain('find');
      expect(finding?.line).toBe(2);
      const dir = await makeProject({
        'tsconfig.json': TSCONFIG,
        'package.json': PACKAGE,
        ...files,
      });
      const whole = await promiseOfOp(
        check(await projectInfo(dir), { strict: false, json: false }, realPorts),
      );
      expect(whole.exitCode).toBe(1);
      expect(whole.findings.map((f) => f.rule)).toContain(DEP_NAMES_RULE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[SP-57] the finding message is the row text of no-conflicting-dep-names, with the name and the places filled',
    async () => {
      const files = { 'src/a.ts': opWith('a', QUERY), 'src/b.ts': opWith('b', FIND) };
      const found = await run(files);
      expect(found).toHaveLength(1);
      expect(found[0]?.message).toBe(
        'The dep `db` is declared with different types in one package: ' +
          '`{ query(sql: string): number; }` at src/a.ts:2, ' +
          '`{ find(id: string): string; }` at src/b.ts:2, ' +
          'so one `wire` map cannot serve all of them and a reader cannot trust the name. ' +
          'Fix: rename one of the deps in its `deps` object so each name has one type',
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[SP-56] three ops with two distinct types still give one finding for the name',
    async () => {
      const found = await run({
        'src/a.ts': opWith('a', QUERY),
        'src/b.ts': opWith('b', QUERY),
        'src/c.ts': opWith('c', FIND),
      });
      expect(found).toHaveLength(1);
      const text = found[0]?.message ?? '';
      expect(`${found[0]?.file ?? ''} ${text}`).toContain('src/c.ts');
      expect(`${found[0]?.file ?? ''} ${text}`).toMatch(/src\/(a|b)\.ts/);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[SP-56] the same name with the same type is silent',
    async () => {
      expect(
        await run({ 'src/a.ts': opWith('a', QUERY), 'src/b.ts': opWith('b', QUERY) }),
      ).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[SP-56] a type written through an alias equals the same type written inline',
    async () => {
      const aliased = [
        HEAD,
        `export type Db = ${QUERY};`,
        "export const a = op<{ deps: { db: Db } }>('a')(async () => 1);",
        '',
      ].join('\n');
      expect(await run({ 'src/a.ts': aliased, 'src/b.ts': opWith('b', QUERY) })).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[SP-56] different names with different types are silent',
    async () => {
      const cache = [
        HEAD,
        `export const b = op<{ deps: { cache: ${FIND} } }>('b')(async () => 1);`,
        '',
      ].join('\n');
      expect(await run({ 'src/a.ts': opWith('a', QUERY), 'src/b.ts': cache })).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[SP-56] two packages may own the same name with different types',
    async () => {
      const found = await run({
        'packages/a/package.json': PACKAGE,
        'packages/a/src/a.ts': opWith('a', QUERY),
        'packages/b/package.json': PACKAGE,
        'packages/b/src/b.ts': opWith('b', FIND),
      });
      expect(found).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[SP-56] a conflict inside one nested package is found and the other package is not mixed in',
    async () => {
      const found = await run({
        'packages/a/package.json': PACKAGE,
        'packages/a/src/one.ts': opWith('one', QUERY),
        'packages/a/src/two.ts': opWith('two', FIND),
        'packages/b/package.json': PACKAGE,
        'packages/b/src/b.ts': opWith('b', OTHER),
      });
      expect(found).toHaveLength(1);
      const [first] = found;
      const text = first === undefined ? '' : formatFinding(first);
      expect(text).toContain('packages/a/src/one.ts');
      expect(text).toContain('packages/a/src/two.ts');
      expect(text).not.toContain('packages/b');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[SP-56] a spec written as a named type is read too',
    async () => {
      const named = [
        HEAD,
        `type Spec = { deps: { db: ${QUERY} } };`,
        "export const a = op<Spec>('a')(async () => 1);",
        '',
      ].join('\n');
      const found = await run({ 'src/a.ts': named, 'src/b.ts': opWith('b', FIND) });
      expect(found).toHaveLength(1);
      expect(found[0]?.rule).toBe(DEP_NAMES_RULE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[SP-56] a type that does not resolve is skipped',
    async () => {
      const broken = [
        "import type { Missing } from './does-not-exist.ts';",
        HEAD,
        "export const a = op<{ deps: { db: Missing } }>('a')(async () => 1);",
        '',
      ].join('\n');
      expect(await run({ 'src/a.ts': broken, 'src/b.ts': opWith('b', FIND) })).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[SP-56] ops without deps or without a literal spec are ignored',
    async () => {
      const plain = [
        HEAD,
        "export const a = op<{ errors: never }>('a')(async () => 1);",
        "export const b = op('b')(async () => 1);",
        '',
      ].join('\n');
      expect(await run({ 'src/a.ts': plain, 'src/b.ts': opWith('b', FIND) })).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[SP-56] declaration files and node_modules are not read',
    async () => {
      const declared = `declare const x: unknown;\nexport declare const a: ReturnType<typeof import('@better-effect/core').op<{ deps: { db: ${QUERY} } }>>;\n`;
      const found = await run({
        'src/types.d.ts': declared,
        'node_modules/lib/index.ts': opWith('lib', QUERY),
        'src/b.ts': opWith('b', FIND),
      });
      expect(found).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[SP-56] a project without a tsconfig has nothing to analyse', async () => {
    const dir = await makeProject({
      'src/a.ts': opWith('a', QUERY),
      'src/b.ts': opWith('b', FIND),
    });
    const { rm } = await import('node:fs/promises');
    await rm(`${dir}/tsconfig.json`);
    expect(await checkDepNames(await projectInfo(dir), realPorts)).toStrictEqual([]);
  });

  it(
    '[SP-56] a source file with a syntax error does not stop the step',
    async () => {
      const found = await run({
        'src/broken.ts': 'export const = = ;\nop<{ deps: {',
        'src/a.ts': opWith('a', QUERY),
        'src/b.ts': opWith('b', FIND),
      });
      expect(found).toHaveLength(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
