/*
Feature: consistent dep names (one dep name, one type per package)
  As a developer who wires ops with one `wire` map per package
  I want `better-effect check` to flag a dep name that is declared with two different types
  So that a name like `db` can be trusted to mean one thing, and one map can serve every op

  Background:
    Given a project in a temp directory with real files and a tsconfig that includes every .ts file
    And the step reads the op specs (`op<{ deps: { name: Type } }>()`) of every source file of the compiler program
    And the table dep name to declared types is kept per package, the folder of the nearest package.json (Q-LT-26)
    And the finding id is `@better-effect/consistent-dep-names`

  @DL-47 @G3-CC-03 @G8-EA-08 @SP-56
  Scenario: the same name with two types in one package is one finding with both places
    Given src/a.ts declares an op with dep `db` of type `{ query(sql: string): number }`
    And src/b.ts declares an op with dep `db` of type `{ find(id: string): string }`
    When the step runs
    Then there is one finding for the name `db`
    And its message names both files and both lines and both types
    And the check around it exits 1

  @DL-47 @SP-56
  Scenario: three ops with two distinct types still give one finding for the name
    Given two ops declare `db` with one type and a third op declares `db` with another
    When the step runs
    Then there is one finding for `db` and its message names every place

  @DL-47 @SP-56
  Scenario: the same name with the same type is silent
    Given two ops in different files declare `db` with the same written type
    When the step runs
    Then there are no findings

  @DL-47 @SP-56
  Scenario: a type written through an alias equals the same type written inline
    Given `type Db = { query(sql: string): number }` and one op declaring `db: Db`
    And another op declaring `db: { query(sql: string): number }`
    When the step runs
    Then there are no findings

  @DL-47 @SP-56
  Scenario: different names with different types are silent
    Given one op declares `db` and another declares `cache` with other types
    When the step runs
    Then there are no findings

  @DL-47 @SP-56 @Q-LT-26
  Scenario: two packages may own the same name with different types
    Given packages/a and packages/b each have a package.json
    And each declares an op with dep `db` of a different type
    When the step runs
    Then there are no findings

  @DL-47 @SP-56 @Q-LT-26
  Scenario: a conflict inside one nested package is found and the other package is not mixed in
    Given packages/a has two ops with conflicting `db` types and packages/b has one `db` of a third type
    When the step runs
    Then there is one finding and both of its places are in packages/a

  @DL-47 @SP-56
  Scenario: a spec written as a named type is read too
    Given `type Spec = { deps: { db: A } }` used as `op<Spec>()` and another op declaring `db` as B
    When the step runs
    Then there is one finding for `db`

  @DL-47 @SP-56
  Scenario: a type that does not resolve is skipped
    Given an op declares `db` of a type imported from a module that does not exist
    And another op declares `db` of a real type
    When the step runs
    Then there are no findings and nothing throws

  @DL-47 @SP-56
  Scenario: ops without deps or without a literal spec are ignored
    Given an op with `op<{ errors: never }>()` and an op with no type argument
    When the step runs
    Then there are no findings

  @DL-47 @SP-56
  Scenario: declaration files and node_modules are not read
    Given a .d.ts file and a file under node_modules that declare conflicting `db` ops
    When the step runs
    Then there are no findings

  @DL-47 @SP-56
  Scenario: a project without a tsconfig has nothing to analyse
    Given a project folder with sources and no tsconfig.json
    When the step runs
    Then there are no findings and nothing throws

  @DL-47 @SP-56
  Scenario: a source file with a syntax error does not stop the step
    Given one file cannot be parsed and two other files conflict on `db`
    When the step runs
    Then the conflict is still reported

Unit tests are generated from this BDD description.
*/
import { afterAll, describe, expect, it } from '@rstest/core';
import { check, formatFinding } from '../src/check.ts';
import { DEP_NAMES_RULE, checkDepNames } from '../src/check/dep-names.ts';
import type { CheckFinding } from '../src/types.ts';
import { cleanupProjects, makeProject, projectInfo, realPorts } from './support/project.ts';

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
  it('[SP-56] the same name with two types in one package is one finding with both places', async () => {
    const files = { 'src/a.ts': opWith('a', QUERY), 'src/b.ts': opWith('b', FIND) };
    const found = await run(files);
    expect(found).toHaveLength(1);
    const [finding] = found;
    expect(finding?.rule).toBe(DEP_NAMES_RULE);
    const text = formatFinding(finding as CheckFinding);
    expect(text).toContain('db');
    expect(text).toContain('src/a.ts');
    expect(text).toContain('src/b.ts');
    expect(text).toContain('query');
    expect(text).toContain('find');
    expect(finding?.line).toBe(2);
    const dir = await makeProject({ 'tsconfig.json': TSCONFIG, 'package.json': PACKAGE, ...files });
    const whole = await check(await projectInfo(dir), { strict: false, json: false }, realPorts);
    expect(whole.exitCode).toBe(1);
    expect(whole.findings.map((f) => f.rule)).toContain(DEP_NAMES_RULE);
  });

  it('[SP-56] three ops with two distinct types still give one finding for the name', async () => {
    const found = await run({
      'src/a.ts': opWith('a', QUERY),
      'src/b.ts': opWith('b', QUERY),
      'src/c.ts': opWith('c', FIND),
    });
    expect(found).toHaveLength(1);
    const text = found[0]?.message ?? '';
    expect(`${found[0]?.file ?? ''} ${text}`).toContain('src/c.ts');
    expect(`${found[0]?.file ?? ''} ${text}`).toMatch(/src\/(a|b)\.ts/);
  });

  it('[SP-56] the same name with the same type is silent', async () => {
    expect(await run({ 'src/a.ts': opWith('a', QUERY), 'src/b.ts': opWith('b', QUERY) })).toEqual(
      [],
    );
  });

  it('[SP-56] a type written through an alias equals the same type written inline', async () => {
    const aliased = [
      HEAD,
      `export type Db = ${QUERY};`,
      'export const a = op<{ deps: { db: Db } }>()(async function a() { return 1; });',
      '',
    ].join('\n');
    expect(await run({ 'src/a.ts': aliased, 'src/b.ts': opWith('b', QUERY) })).toEqual([]);
  });

  it('[SP-56] different names with different types are silent', async () => {
    const cache = [
      HEAD,
      `export const b = op<{ deps: { cache: ${FIND} } }>()(async function b() { return 1; });`,
      '',
    ].join('\n');
    expect(await run({ 'src/a.ts': opWith('a', QUERY), 'src/b.ts': cache })).toEqual([]);
  });

  it('[SP-56] two packages may own the same name with different types', async () => {
    const found = await run({
      'packages/a/package.json': PACKAGE,
      'packages/a/src/a.ts': opWith('a', QUERY),
      'packages/b/package.json': PACKAGE,
      'packages/b/src/b.ts': opWith('b', FIND),
    });
    expect(found).toEqual([]);
  });

  it('[SP-56] a conflict inside one nested package is found and the other package is not mixed in', async () => {
    const found = await run({
      'packages/a/package.json': PACKAGE,
      'packages/a/src/one.ts': opWith('one', QUERY),
      'packages/a/src/two.ts': opWith('two', FIND),
      'packages/b/package.json': PACKAGE,
      'packages/b/src/b.ts': opWith('b', OTHER),
    });
    expect(found).toHaveLength(1);
    const text = formatFinding(found[0] as CheckFinding);
    expect(text).toContain('packages/a/src/one.ts');
    expect(text).toContain('packages/a/src/two.ts');
    expect(text).not.toContain('packages/b');
  });

  it('[SP-56] a spec written as a named type is read too', async () => {
    const named = [
      HEAD,
      `type Spec = { deps: { db: ${QUERY} } };`,
      'export const a = op<Spec>()(async function a() { return 1; });',
      '',
    ].join('\n');
    const found = await run({ 'src/a.ts': named, 'src/b.ts': opWith('b', FIND) });
    expect(found).toHaveLength(1);
    expect(found[0]?.rule).toBe(DEP_NAMES_RULE);
  });

  it('[SP-56] a type that does not resolve is skipped', async () => {
    const broken = [
      "import type { Missing } from './does-not-exist.ts';",
      HEAD,
      'export const a = op<{ deps: { db: Missing } }>()(async function a() { return 1; });',
      '',
    ].join('\n');
    expect(await run({ 'src/a.ts': broken, 'src/b.ts': opWith('b', FIND) })).toEqual([]);
  });

  it('[SP-56] ops without deps or without a literal spec are ignored', async () => {
    const plain = [
      HEAD,
      'export const a = op<{ errors: never }>()(async function a() { return 1; });',
      'export const b = op()(async function b() { return 1; });',
      '',
    ].join('\n');
    expect(await run({ 'src/a.ts': plain, 'src/b.ts': opWith('b', FIND) })).toEqual([]);
  });

  it('[SP-56] declaration files and node_modules are not read', async () => {
    const declared = `declare const x: unknown;\nexport declare const a: ReturnType<typeof import('@better-effect/core').op<{ deps: { db: ${QUERY} } }>>;\n`;
    const found = await run({
      'src/types.d.ts': declared,
      'node_modules/lib/index.ts': opWith('lib', QUERY),
      'src/b.ts': opWith('b', FIND),
    });
    expect(found).toEqual([]);
  });

  it('[SP-56] a project without a tsconfig has nothing to analyse', async () => {
    const dir = await makeProject({
      'src/a.ts': opWith('a', QUERY),
      'src/b.ts': opWith('b', FIND),
    });
    const { rm } = await import('node:fs/promises');
    await rm(`${dir}/tsconfig.json`);
    expect(await checkDepNames(await projectInfo(dir), realPorts)).toEqual([]);
  });

  it('[SP-56] a source file with a syntax error does not stop the step', async () => {
    const found = await run({
      'src/broken.ts': 'export const = = ;\nop<{ deps: {',
      'src/a.ts': opWith('a', QUERY),
      'src/b.ts': opWith('b', FIND),
    });
    expect(found).toHaveLength(1);
  });
});
