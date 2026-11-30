/*
Feature: codemod declares the errors and deps of the op inside an Effect-form `yield*` operand (T-1370, router run 5)
  Source: ai-plans/bdd/lint/migrate-gen-effect-operand-spec.feature.md
  As the migration CLI
  I want a generator that yields `Effect.forEach(xs, (x) => f(x), options)` or `op.pipe(Effect.catchTags(...))` /
    `op.pipe(Effect.catchTag(...))` to get the spec entries of the core form those operands become
  So that the migrated file passes tsc without the repair stage ("use: dep not declared", handler.ts:84 and :129)

  Background:
    Given a real project with the workspace packages linked, one source file with `Effect.gen` and `Effect.fn`
      generators, and a consumer file that compares the errors and deps of each migrated op with the exact expected
      types in both directions

  @T-1370 @router:src/handler.ts
  Scenario: the multi-pass codemod writes the operand entries and the file type-checks (valid)
    When the codemod runs to its fixpoint
    Then there is no error, the text names no `typeof all` or `typeof recover` and tsc reports nothing

  @T-1370
  Scenario: the repair stage has nothing left to add (valid)
    Given the file the codemod wrote (after both runs)
    When the repair stage runs
    Then no round runs and the text is the same

  @T-1370
  Scenario: a second codemod run changes nothing (idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

Unit tests are generated from this BDD description.
*/
import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { repairLoop } from '../src/repair.ts';
import type { RepairResult } from '../src/repair.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const SOURCE = [
  "import { Effect } from 'effect';",
  "import type { Op } from '@better-effect/core';",
  '',
  'export class Boom {',
  "  readonly name = 'Boom';",
  '}',
  'declare const deliver: (t: string) => Op<number, Boom, { delivery: { send: number } }>;',
  'declare const fanOut: (e: string) => Op<number[], Boom, { fan: { go: number } }>;',
  '',
  'export const send = (targets: readonly string[]) =>',
  '  Effect.gen(function* () {',
  "    return yield* Effect.forEach(targets, (t) => deliver(t), { concurrency: 'unbounded' });",
  '  });',
  '',
  'export const route = Effect.fn(function* (e: string) {',
  '  const routed = yield* fanOut(e).pipe(Effect.catchTags({ Boom: () => Effect.succeed([1]) }));',
  '  return routed;',
  '});',
  '',
  'export const single = (e: string) =>',
  '  Effect.gen(function* () {',
  "    return yield* fanOut(e).pipe(Effect.catchTag('Boom', () => Effect.succeed([2])));",
  '  });',
  '',
];

const CHECK = [
  "import type { Deps, ErrorOf } from '@better-effect/core';",
  "import type { Boom, route, send, single } from './a.ts';",
  '',
  'type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;',
  'type S = ReturnType<typeof send>;',
  'type R = ReturnType<typeof route>;',
  'type O = ReturnType<typeof single>;',
  '',
  'export const sendErrors: Same<ErrorOf<S>, Boom> = true;',
  'export const sendDeps: Same<Deps<S>, { delivery: { send: number } }> = true;',
  'export const routeErrors: Same<ErrorOf<R>, never> = true;',
  'export const routeDeps: Same<Deps<R>, { fan: { go: number } }> = true;',
  'export const singleErrors: Same<ErrorOf<O>, never> = true;',
  'export const singleDeps: Same<Deps<O>, { fan: { go: number } }> = true;',
  '',
];

interface Migrated {
  readonly first: string;
  readonly second: string;
  readonly errors: readonly unknown[];
  readonly tsc: string;
  readonly repaired: RepairResult;
  readonly afterRepair: string;
}

async function migrate(): Promise<Migrated> {
  const dir = await makeProject({
    'src/a.ts': SOURCE.join('\n'),
    'src/check.ts': CHECK.join('\n'),
    'package.json': '{"type":"module"}',
  });
  await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
  const options = { cwd: dir, files: ['src/a.ts'], plugin: await loadRealPlugin() };
  const one = await runCodemod(options, realPorts);
  const first = await readFileText(dir, 'src/a.ts');
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  await runCodemod(options, realPorts);
  const second = await readFileText(dir, 'src/a.ts');
  const repaired = await repairLoop(await projectInfo(dir), realPorts);
  const afterRepair = await readFileText(dir, 'src/a.ts');
  return {
    first,
    second,
    errors: one.errors,
    tsc: checked.stdout + checked.stderr,
    repaired,
    afterRepair,
  };
}

let pending: Promise<Migrated> | undefined;
function migrated(): Promise<Migrated> {
  pending ??= migrate();
  return pending;
}

describe('codemod over generators yielding Effect-form combinator operands', () => {
  it('[T-1370] the multi-pass codemod writes the operand entries and the file type-checks', async () => {
    const { first, errors, tsc } = await migrated();
    expect(errors).toEqual([]);
    expect(first).not.toContain('typeof all');
    expect(first).not.toContain('typeof recover');
    expect(tsc).toBe('');
  });

  it('[T-1370] the repair stage has nothing left to add', async () => {
    const { first, repaired, afterRepair } = await migrated();
    expect(repaired.rounds).toBe(0);
    expect(repaired.changedFiles).toEqual([]);
    expect(afterRepair).toBe(first);
  });

  it('[T-1370] a second codemod run changes nothing', async () => {
    const { first, second } = await migrated();
    expect(second).toBe(first);
  });
});
