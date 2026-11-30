/*
Feature: the full codemod converts the router aws-secrets adapter whose `use` and release are rewritten in an earlier pass (T-1352, router upgrade run 3)
  As the migration CLI
  I want `Effect.acquireUseRelease(local(...), (dir) => { ...; return local(...).pipe(Effect.andThen(...), Effect.asVoid); }, (dir) => local(...).pipe(Effect.ignore))` inside `Layer.succeed(Service, {...})` to become an op with an `await using` resource
  So that the enclosing `Layer.succeed` is converted too and no `effect` import stays behind

  Background:
    Given a real project with two files (the service in endpoint.ts, the adapter in aws-secrets.ts) and the real lint plugin with every migrate rule

  @T-1352 @router:src/cli/aws-secrets.ts:43
  Scenario: the codemod converts the call although its use already holds a migrated op call
    Given the adapter writes a secret through a temp directory (`Effect.try` helpers, block-body `use`, release swallowed by `Effect.ignore`)
    When the codemod runs to a fixed point
    Then there is no error and no residual site
    And no `Effect.acquireUseRelease` and no `Layer.succeed` is left
    And the member holds `await using directory = await useOp(resource(`

  @T-1352
  Scenario: a second run changes nothing (idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

  @T-1352
  Scenario: a use whose returned value is not a call stays a fallback (exceptional)
    Given the `use` function returns a conditional expression of two effects
    When the codemod runs
    Then the text keeps `Effect.acquireUseRelease` and one resource-shape site is reported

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

const SECRETS = `import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Effect, Layer } from 'effect';
import { OperatorCallFailed, OperatorSecrets } from './endpoint.ts';

function reason(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

const awsCli = (operation: string, args: readonly string[]) =>
  Effect.try({
    try: () => args.join(' '),
    catch: (cause) =>
      new OperatorCallFailed({ message: \`aws \${operation}: \${reason(cause)}\`, cause }),
  });

const local = <A>(operation: string, run: () => A) =>
  Effect.try({
    try: run,
    catch: (cause) => new OperatorCallFailed({ message: \`\${operation}: \${reason(cause)}\`, cause }),
  });

export const awsSecretsLayer = Layer.succeed(OperatorSecrets, {
  read: (secretId) => awsCli('get', ['get', secretId]).pipe(Effect.asVoid),
  write: (secretId, value) =>
    Effect.acquireUseRelease(
      local('create secret temp directory', () => mkdtempSync(join(tmpdir(), 'x-'))),
      (directory) => {
        const file = join(directory, 'secret.txt');
        return local('write secret temp file', () =>
          writeFileSync(file, value, { encoding: 'utf8', mode: 0o600 }),
        ).pipe(
          Effect.andThen(awsCli('put', ['put', secretId, \`file://\${file}\`])),
          Effect.asVoid,
        );
      },
      (directory) =>
        local('remove secret temp directory', () =>
          rmSync(directory, { force: true, recursive: true }),
        ).pipe(Effect.ignore),
    ),
});
`;

const ENDPOINT = `import { Data, Effect, Context } from 'effect';

export class OperatorCallFailed extends Data.TaggedError('OperatorCallFailed')<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export class OperatorSecrets extends Context.Service<
  OperatorSecrets,
  {
    readonly read: (id: string) => Effect.Effect<void, OperatorCallFailed>;
    readonly write: (id: string, value: string) => Effect.Effect<void, OperatorCallFailed>;
  }
>()('x/OperatorSecrets') {}
`;

async function migrate(secrets: string): Promise<{
  readonly first: string;
  readonly second: string;
  readonly residual: readonly string[];
}> {
  const dir = await makeProject({
    'src/cli/aws-secrets.ts': secrets,
    'src/cli/endpoint.ts': ENDPOINT,
  });
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: ['src/cli/aws-secrets.ts', 'src/cli/endpoint.ts'], plugin };
  const one = await runCodemod(options, realPorts);
  expect(one.errors).toEqual([]);
  const first = await readFileText(dir, 'src/cli/aws-secrets.ts');
  const two = await runCodemod(options, realPorts);
  expect(two.errors).toEqual([]);
  return {
    first,
    second: await readFileText(dir, 'src/cli/aws-secrets.ts'),
    residual: one.residual.map((site) => `${site.rule}:${site.messageId}`),
  };
}

describe('full codemod over the router aws-secrets adapter', () => {
  it('[T-1352] the adapter becomes an op with an await using resource, no residual', async () => {
    const { first, residual } = await migrate(SECRETS);
    expect(residual).toEqual([]);
    expect(first).not.toContain('Effect.acquireUseRelease');
    expect(first).not.toContain('Layer.succeed');
    expect(first).toContain('await using directory = await useOp(resource(');
  });

  it('[T-1352] a second run changes nothing', async () => {
    const { first, second } = await migrate(SECRETS);
    expect(second).toBe(first);
  });

  it('[T-1352] a use that returns a conditional keeps the call (exceptional)', async () => {
    const conditional = SECRETS.replace(
      /\.pipe\(\n\s+Effect\.andThen\([^\n]*\n\s+Effect\.asVoid,\n\s+\);/,
      ".pipe(Effect.asVoid) ?? awsCli('put', ['put']);",
    ).replace('return local(', "return value === '' ? awsCli('a', []) : local(");
    const { first } = await migrate(conditional);
    expect(first).toContain('Effect.acquireUseRelease');
  });
});
