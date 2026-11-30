/*
Feature: the full codemod declares the spec of a provide wrapper nested in an op (T-1372, router upgrade run 5)
  As the migration CLI
  I want `return yield* ensure(id).pipe(Effect.provide(Layer.mergeAll(stripeLayer(key), awsSecretsLayer)))` inside a gen, run with one more layer at the top, to come out type-correct without the repair stage
  So that the router command `src/cli/ensure-endpoint.ts` has no tsc error at its provide wrapper and needs no `typeof provide` spec

  Background:
    Given a real project with a service module whose `ensure` needs three services, an adapter `awsSecretsLayer`, and a command whose `main` gen provides two of them and whose top-level run provides the third

  @T-1372 @router:src/cli/ensure-endpoint.ts:128 @router:src/cli/ensure-endpoint.ts:130
  Scenario: the migrated project type-checks and runs
    When the real codemod migrates all files, tsc checks the result and node runs the command
    Then tsc reports nothing
    And the command prints the audit line and its result

  @T-1372
  Scenario: a second run changes nothing (idempotent)
    Given the files the first run wrote
    When the codemod runs again
    Then every file has the same text

  @T-1372
  Scenario: the specs name the operand, never a generic combinator (exceptional)
    Given the migrated command
    Then the nested wrapper and `main` both name `ErrorOf<ReturnType<typeof ensure>>`
    And no spec holds `typeof provide`

Unit tests are generated from this BDD description.
*/
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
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

const ENDPOINT = `import { Context, Data, Effect } from 'effect';
export class Refused extends Data.TaggedError('Refused')<{ readonly message: string }> {}
export class Rejected extends Data.TaggedError('Rejected')<{ readonly message: string }> {}
export class Secrets extends Context.Service<Secrets, {
  readonly write: (id: string, value: string) => Effect.Effect<string, Rejected>;
}>()('x/Secrets') {}
export class Stripe extends Context.Service<Stripe, { readonly key: string }>()('x/Stripe') {}
export class Audit extends Context.Service<Audit, {
  readonly note: (line: string) => Effect.Effect<void>;
}>()('x/Audit') {}
export const requireKey = (key: string | undefined) =>
  key === undefined ? Effect.fail(new Refused({ message: 'no key' })) : Effect.succeed(key);
export const ensure = (id: string) =>
  Effect.gen(function* () {
    const secrets = yield* Secrets;
    const stripe = yield* Stripe;
    const audit = yield* Audit;
    yield* audit.note(id);
    return yield* secrets.write(id, stripe.key);
  });
`;

const SECRETS = `import { Effect, Layer } from 'effect';
import { Secrets } from './endpoint.ts';
export const awsSecretsLayer = Layer.succeed(Secrets, {
  write: (id, value) => Effect.succeed(id + value),
});
`;

const COMMAND = `import { Effect, Exit, Layer } from 'effect';
import { Audit, ensure, requireKey, Stripe } from './endpoint.ts';
import { awsSecretsLayer } from './aws-secrets.ts';
const stripeLayer = (key: string) => Layer.succeed(Stripe, { key });
const auditLayer = Layer.succeed(Audit, { note: (line: string) => Effect.sync(() => console.log(line)) });
const main = Effect.gen(function* () {
  const key = yield* requireKey('k');
  return yield* ensure('id').pipe(Effect.provide(Layer.mergeAll(stripeLayer(key), awsSecretsLayer)));
});
const exit = await Effect.runPromiseExit(main.pipe(Effect.provide(auditLayer)));
console.log(Exit.isSuccess(exit) ? exit.value : 'failed');
`;

const FILES = ['src/endpoint.ts', 'src/aws-secrets.ts', 'src/command.ts'];

async function migrate(): Promise<{
  readonly dir: string;
  readonly first: Readonly<Record<string, string>>;
  readonly second: Readonly<Record<string, string>>;
}> {
  const dir = await makeProject({
    'src/endpoint.ts': ENDPOINT,
    'src/aws-secrets.ts': SECRETS,
    'src/command.ts': COMMAND,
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

describe('codemod over a command whose op provides two of three services', () => {
  it('[T-1372] the migrated project type-checks and the command runs', async () => {
    const { dir } = await migrate();
    const checked = await realPorts.exec.run(
      process.execPath,
      [tscPath, '--noEmit', '-p', 'tsconfig.json'],
      dir,
    );
    expect(checked.stdout + checked.stderr).toBe('');
    expect(checked.code).toBe(0);
    const { stdout } = await exec(
      process.execPath,
      ['--conditions=@better-effect/source', 'src/command.ts'],
      { cwd: dir },
    );
    expect(stdout).toBe('id\nidk\n');
  }, 90_000);

  it('[T-1372] a second run changes nothing', async () => {
    const { first, second } = await migrate();
    expect(second).toEqual(first);
  }, 90_000);

  it('[T-1372] the specs name the operand, never a generic combinator (exceptional)', async () => {
    const { first } = await migrate();
    const command = first['src/command.ts'] ?? '';
    expect(command.split('ErrorOf<ReturnType<typeof ensure>>').length).toBeGreaterThanOrEqual(3);
    expect(command).not.toContain('typeof provide');
  }, 90_000);
});
