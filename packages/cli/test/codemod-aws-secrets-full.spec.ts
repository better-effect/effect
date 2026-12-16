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
  const one = await promiseOfOp(runCodemod(options, realPorts));
  expect(one.errors).toStrictEqual([]);
  const first = await readFileText(dir, 'src/cli/aws-secrets.ts');
  const two = await promiseOfOp(runCodemod(options, realPorts));
  expect(two.errors).toStrictEqual([]);
  return {
    first,
    second: await readFileText(dir, 'src/cli/aws-secrets.ts'),
    residual: one.residual.map((site) => `${site.rule}:${site.messageID}`),
  };
}

describe('full codemod over the router aws-secrets adapter', () => {
  it(
    '[T-1352] the adapter becomes an op with an await using resource, no residual',
    async () => {
      const { first, residual } = await migrate(SECRETS);
      expect(residual).toStrictEqual([]);
      expect(first).not.toContain('Effect.acquireUseRelease');
      expect(first).not.toContain('Layer.succeed');
      expect(first).toContain('await using directory = await useOp(resource(');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1352] a second run changes nothing',
    async () => {
      const { first, second } = await migrate(SECRETS);
      expect(second).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1352] a use that returns a conditional keeps the call (exceptional)',
    async () => {
      const conditional = SECRETS.replace(
        /\.pipe\(\n\s+Effect\.andThen\([^\n]*\n\s+Effect\.asVoid,\n\s+\);/,
        ".pipe(Effect.asVoid) ?? awsCli('put', ['put']);",
      ).replace('return local(', "return value === '' ? awsCli('a', []) : local(");
      const { first } = await migrate(conditional);
      expect(first).toContain('Effect.acquireUseRelease');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
