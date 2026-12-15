import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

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
  const one = await promiseOfOp(runCodemod(options, realPorts));
  expect(one.errors).toStrictEqual([]);
  const first = await readFileText(dir, FILE);
  const two = await promiseOfOp(runCodemod(options, realPorts));
  expect(two.errors).toStrictEqual([]);
  return { first, second: await readFileText(dir, FILE) };
}

describe('full codemod over the router aws-secrets test', () => {
  it(
    '[T-1363] the failure expectation reads name and no _tag is left on it',
    async () => {
      const { first } = await migrate();
      expect(first).toContain("name: 'OperatorCallFailed'");
      expect(first).not.toContain("_tag: 'OperatorCallFailed'");
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1363] a second run changes nothing',
    async () => {
      const { first, second } = await migrate();
      expect(second).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1363] a _tag of plain data stays (exceptional)',
    async () => {
      const { first } = await migrate();
      expect(first).toContain("expect(payload).toMatchObject({ _tag: 'Data' })");
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
