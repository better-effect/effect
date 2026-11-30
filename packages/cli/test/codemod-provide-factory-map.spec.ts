/*
Feature: the full codemod builds a factory map that is handed to provide (T-1361, router upgrade run 4)
  As the migration CLI
  I want `Effect.provide(Layer.mergeAll(stripeLayer(key), awsSecretsLayer))` and `Effect.provide(awsSecretsLayer)` to come out with the layer map built by wire
  So that the migrated project type-checks and the ops read their services, not the functions that make them

  Background:
    Given a real project with a service module, an adapter `export const awsSecretsLayer = Layer.succeed(Secrets, {...})`, a command that provides `Layer.mergeAll(stripeLayer(key), awsSecretsLayer)` and a test that provides `awsSecretsLayer` alone

  @T-1361 @router:src/cli/ensure-endpoint.ts:136 @router:test/aws-secrets.test.ts:27
  Scenario: the migrated project type-checks and runs
    When the real codemod migrates all files, tsc checks the result and node runs both entries
    Then tsc reports nothing
    And the command prints its result and the secrets test prints its result (no `write is not a function`)

  @T-1361
  Scenario: a second run changes nothing (idempotent)
    Given the files the first run wrote
    When the codemod runs again
    Then every file has the same text

  @T-1361
  Scenario: the maps are built by wire and not handed over as deps (exceptional)
    Given the migrated command and test
    Then each holds `wire(` and neither holds `provide(job, {` or `, awsSecretsLayer)`

Unit tests are generated from this BDD description.
*/
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const exec = promisify(execFile);
const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const ENDPOINT = `import { Effect, Context } from 'effect';
export class OperatorSecrets extends Context.Service<OperatorSecrets, {
  readonly write: (id: string, value: string) => Effect.Effect<string, never>;
}>()('x/OperatorSecrets') {}
export class Stripe extends Context.Service<Stripe, {
  readonly key: string;
}>()('x/Stripe') {}
export const job = Effect.gen(function* () {
  const secrets = yield* OperatorSecrets;
  const stripe = yield* Stripe;
  return yield* secrets.write(stripe.key, 'v');
});
export const writeOnly = Effect.gen(function* () {
  const secrets = yield* OperatorSecrets;
  return yield* secrets.write('a', 'b');
});
`;

const SECRETS = `import { Effect, Layer } from 'effect';
import { OperatorSecrets } from './endpoint.ts';
export const awsSecretsLayer = Layer.succeed(OperatorSecrets, {
  write: (id, value) => Effect.succeed(id + value),
});
`;

const COMMAND = `import { Effect, Layer } from 'effect';
import { job, Stripe } from './endpoint.ts';
import { awsSecretsLayer } from './aws-secrets.ts';
const stripeLayer = (key: string) => Layer.succeed(Stripe, { key });
export const go = (key: string) =>
  job.pipe(Effect.provide(Layer.mergeAll(stripeLayer(key), awsSecretsLayer)));
`;

const SECRETS_TEST = `import { Effect } from 'effect';
import { writeOnly } from './endpoint.ts';
import { awsSecretsLayer } from './aws-secrets.ts';
export const write = writeOnly.pipe(Effect.provide(awsSecretsLayer));
`;

const CHECK = `import { run, unwrap } from '@better-effect/core';
import { go } from './command.ts';
import { write } from './secrets.test.ts';
const command = unwrap(await run(go('k'), {}));
const secret = unwrap(await run(write, {}));
console.log(JSON.stringify({ command, secret }));
`;

const FILES = ['src/endpoint.ts', 'src/aws-secrets.ts', 'src/command.ts', 'src/secrets.test.ts'];

async function migrate(): Promise<{
  readonly dir: string;
  readonly first: Readonly<Record<string, string>>;
  readonly second: Readonly<Record<string, string>>;
}> {
  const dir = await makeProject({
    'src/endpoint.ts': ENDPOINT,
    'src/aws-secrets.ts': SECRETS,
    'src/command.ts': COMMAND,
    'src/secrets.test.ts': SECRETS_TEST,
    'package.json': JSON.stringify({ type: 'module' }),
  });
  await linkWorkspace(dir, ['core', 'wire']);
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: FILES, plugin };
  const read = async (): Promise<Record<string, string>> =>
    Object.fromEntries(
      await Promise.all(FILES.map(async (file) => [file, await readFileText(dir, file)] as const)),
    );
  expect((await runCodemod(options, realPorts)).errors).toEqual([]);
  const first = await read();
  expect((await runCodemod(options, realPorts)).errors).toEqual([]);
  return { dir, first, second: await read() };
}

describe('codemod over a command and a test that provide layer maps', () => {
  it('[T-1361] the migrated project type-checks and both entries run', async () => {
    const { dir } = await migrate();
    const checked = await realPorts.exec.run(
      process.execPath,
      [tscPath, '--noEmit', '-p', 'tsconfig.json'],
      dir,
    );
    expect(checked.stdout + checked.stderr).toBe('');
    expect(checked.code).toBe(0);
    await writeFile(join(dir, 'src/check.ts'), CHECK);
    const { stdout } = await exec(
      process.execPath,
      ['--conditions=@better-effect/source', 'src/check.ts'],
      { cwd: dir },
    );
    expect(JSON.parse(stdout)).toEqual({ command: 'kv', secret: 'ab' });
  }, 90_000);

  it('[T-1361] a second run changes nothing', async () => {
    const { first, second } = await migrate();
    expect(second).toEqual(first);
  }, 90_000);

  it('[T-1361] the maps are built by wire and not handed over as deps (exceptional)', async () => {
    const { first } = await migrate();
    for (const file of ['src/command.ts', 'src/secrets.test.ts']) {
      expect(first[file]).toContain('wire(');
    }
    expect(first['src/command.ts']).not.toContain('provide(job, {');
    expect(first['src/secrets.test.ts']).not.toContain(', awsSecretsLayer)');
  }, 90_000);
});
