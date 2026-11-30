/*
Feature: full codemod rewrites a `_tag` key in an expectation on a flipped failure (T-1363, router upgrade run 4)
  As the migration CLI
  I want `expect(error).toMatchObject({ _tag: 'X', ... })` on a value from `Effect.flip` to read `name`
  So that the migrated test no longer carries a `_tag` the failure does not have

  Background:
    Given a real project with the router test file and the real lint plugin with every migrate rule

  @T-1363 @router:test/aws-secrets.test.ts:32
  Scenario: the expectation reads `name` after the codemod
    Given the test flips a failure and expects `toMatchObject({ _tag: 'OperatorCallFailed', message })`
    When the codemod runs to a fixed point
    Then there is no error
    And the text holds `name: 'OperatorCallFailed'` and no `_tag`

  @T-1363
  Scenario: a second run changes nothing (idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

  @T-1363
  Scenario: a `_tag` of plain data stays (exceptional)
    Given an expectation `expect(payload).toMatchObject({ _tag: 'Data' })` on a value that is not a failure
    When the codemod runs
    Then that `_tag` key stays as written

Unit tests are generated from this BDD description.
*/
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const FILE = 'src/aws-secrets.test.ts';

const TEST = `import { join } from 'node:path';
import { afterEach, describe, expect, it, rs } from '@rstest/core';
import { Effect } from 'effect';
import { awsSecretsLayer } from './cli/aws-secrets.ts';
import { OperatorSecrets } from './cli/endpoint.ts';

describe('awsSecretsLayer', () => {
  afterEach(() => {
    rs.unstubAllEnvs();
  });

  it('reports temp-file failures as OperatorCallFailed, not a defect', async () => {
    rs.stubEnv('TMPDIR', join(import.meta.dirname, 'does-not-exist', 'nested'));
    const write = Effect.gen(function* () {
      const secrets = yield* OperatorSecrets;
      return yield* secrets.write('secret-id', 'whsec_value');
    }).pipe(Effect.provide(awsSecretsLayer));
    const error = await Effect.runPromise(Effect.flip(write));
    expect(error).toMatchObject({
      _tag: 'OperatorCallFailed',
      message: expect.stringMatching(/^create secret temp directory: ENOENT/),
    });
    const payload = JSON.parse('{}');
    expect(payload).toMatchObject({ _tag: 'Data' });
  });
});
`;

async function migrate(): Promise<{ readonly first: string; readonly second: string }> {
  const dir = await makeProject({ [FILE]: TEST });
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: [FILE], plugin };
  const one = await runCodemod(options, realPorts);
  expect(one.errors).toEqual([]);
  const first = await readFileText(dir, FILE);
  const two = await runCodemod(options, realPorts);
  expect(two.errors).toEqual([]);
  return { first, second: await readFileText(dir, FILE) };
}

describe('full codemod over the router aws-secrets test', () => {
  it('[T-1363] the failure expectation reads name and no _tag is left on it', async () => {
    const { first } = await migrate();
    expect(first).toContain("name: 'OperatorCallFailed'");
    expect(first).not.toContain("_tag: 'OperatorCallFailed'");
  });

  it('[T-1363] a second run changes nothing', async () => {
    const { first, second } = await migrate();
    expect(second).toBe(first);
  });

  it('[T-1363] a _tag of plain data stays (exceptional)', async () => {
    const { first } = await migrate();
    expect(first).toContain("expect(payload).toMatchObject({ _tag: 'Data' })");
  });
});
