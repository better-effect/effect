/*
Feature: codemod declares the deps of the operands when a generator yields a core combinator call (T-1362, router run 4)
  Source: ai-plans/bdd/lint/migrate-gen-op-spec-operand-deps.feature.md
  As the migration CLI
  I want `yield* all(xs.map((x) => f(x)), options)` and `yield* recover(op, handlers)` to get the errors and deps of
    their operand ops in the op spec
  So that the migrated file passes tsc (`ReturnType<typeof all>` erases the type arguments: "use: dep not declared")

  Background:
    Given a real project with the workspace packages linked, one source file and a consumer file that compares the
    errors and deps of the migrated op with the exact expected types in both directions

  @T-1362 @router:src/handler.ts
  Scenario: the migrated file has no query of `typeof all` or `typeof recover` and type-checks (valid)
    When the codemod runs
    Then there is no error, the spec reads the operand ops and tsc reports nothing

  @T-1362
  Scenario: a second run changes nothing (idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

Unit tests are generated from this BDD description.
*/
import { createRequire } from 'node:module';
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

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const SOURCE = [
  "import { Effect } from 'effect';",
  "import { all, recover } from '@better-effect/core';",
  "import type { Op } from '@better-effect/core';",
  '',
  'export class Boom {',
  "  readonly name = 'Boom';",
  '}',
  'declare const deliver: (t: string) => Op<number, Boom, { delivery: { send: number } }>;',
  'declare const fanOut: (e: string) => Op<number[], Boom, { fan: { go: number } }>;',
  '',
  'export const route = (targets: readonly string[]) =>',
  '  Effect.gen(function* () {',
  "    const sent = yield* all(targets.map((t) => deliver(t)), { concurrency: 'unbounded' });",
  "    const fanned = yield* recover(fanOut('x'), { Boom: () => Effect.succeed([1]) });",
  '    return [sent, fanned];',
  '  });',
  '',
];

const CHECK = [
  "import type { Deps, ErrorOf } from '@better-effect/core';",
  "import type { Boom, route } from './a.ts';",
  '',
  'type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;',
  'type R = ReturnType<typeof route>;',
  '',
  'export const routeErrors: Same<ErrorOf<R>, Boom> = true;',
  'export const routeDeps: Same<Deps<R>, { delivery: { send: number } } & { fan: { go: number } }> = true;',
  '',
];

async function migrate(): Promise<{
  first: string;
  second: string;
  errors: readonly unknown[];
  tsc: string;
}> {
  const dir = await makeProject({
    'src/a.ts': SOURCE.join('\n'),
    'src/check.ts': CHECK.join('\n'),
    'package.json': '{"type":"module"}',
  });
  await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
  const options = { cwd: dir, files: ['src/a.ts'], plugin: await loadRealPlugin() };
  const one = await runCodemod(options, realPorts);
  const first = await readFileText(dir, 'src/a.ts');
  await runCodemod(options, realPorts);
  const second = await readFileText(dir, 'src/a.ts');
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  return { first, second, errors: one.errors, tsc: checked.stdout + checked.stderr };
}

describe('codemod over a generator yielding generic core combinator calls', () => {
  it('[T-1362] the spec reads the operand ops and the consumer type-checks', async () => {
    const { first, errors, tsc } = await migrate();
    expect(errors).toEqual([]);
    expect(first).not.toContain('typeof all');
    expect(first).not.toContain('typeof recover');
    expect(tsc).toBe('');
  });

  it('[T-1362] a second run changes nothing', async () => {
    const { first, second } = await migrate();
    expect(second).toBe(first);
  });
});
