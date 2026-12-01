/*
Feature: the dep-name check reports under its renamed finding id
  As a developer who reads `better-effect check` output or a config that names the check
  I want the whole-program dep-name check to use the id `@better-effect/no-conflicting-dep-names`
  So that the check and the lint row it belongs to carry one name (DL-95 Q-LT-25)

  @DL-95 @Q-LT-25
  Scenario: [DN-01] the finding id constant is the new id
    When `DEP_NAMES_RULE` is read from the dep-name step
    Then it is `@better-effect/no-conflicting-dep-names`
    And the old id `@better-effect/consistent-dep-names` appears in no finding of the step

  @DL-95 @Q-LT-25
  Scenario: [DN-02] a conflict still gives one finding under the new id
    Given two ops in one package declare the dep `db` with different types
    When the step runs
    Then there is one finding and its `rule` is `@better-effect/no-conflicting-dep-names`

Unit tests are generated from this BDD description.
*/
import { afterAll, describe, expect, it } from '@rstest/core';
import { checkDepNames, DEP_NAMES_RULE } from '../src/check/dep-names.ts';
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

function opWith(name: string, dep: string): string {
  return [
    "import { op } from '@better-effect/core';",
    `export const ${name} = op<{ deps: { db: ${dep} } }>()(async function ${name}() { return 1; });`,
    '',
  ].join('\n');
}

afterAll(cleanupProjects);

describe('dep-name check finding id (DL-95)', () => {
  it('[DN-01] the finding id constant is the new id', () => {
    expect(DEP_NAMES_RULE).toBe('@better-effect/no-conflicting-dep-names');
  });

  it('[DN-02] a conflict still gives one finding under the new id', async () => {
    const dir = await makeProject({
      'tsconfig.json': TSCONFIG,
      'package.json': PACKAGE,
      'src/a.ts': opWith('a', '{ query(sql: string): number }'),
      'src/b.ts': opWith('b', '{ find(id: string): string }'),
    });
    const found = await checkDepNames(await projectInfo(dir), realPorts);
    expect(found).toHaveLength(1);
    expect(found[0]?.rule).toBe('@better-effect/no-conflicting-dep-names');
  });
});
