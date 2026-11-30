/*
Feature: codemod declares the errors and deps of named `recover` / catchTags handlers in the op spec (T-1383)
  Source: ai-plans/bdd/lint/migrate-gen-recover-handler-spec.feature.md
  As the migration CLI
  I want a generator that yields `op.pipe(Effect.catchTags({ A: onA }))`, `op.pipe(Effect.catchTag('A', onA))` or
    `recover(op, { A: onA })` to declare the operand's errors minus the recovered tags plus each handler's errors and
    deps
  So that a handler that fails with a new error or uses another op leaves nothing undeclared

  Background:
    Given a real project with the workspace packages linked, one source file whose handlers `onBoom` (fails with a new
      `Other`) and `onMissing` (uses an op with its own error `Gone` and dep `store`) are generators, three generators
      that recover `fanOut` (errors Boom, Missing, Late; dep fan) through them, and a consumer file that compares the
      errors and deps of each migrated op with the exact expected types in both directions

  @T-1383
  Scenario: the multi-pass codemod writes the handler entries and the file type-checks (valid)
    When the codemod runs to its fixpoint
    Then there is no error, the text names no `typeof recover` and tsc reports nothing

  @T-1383
  Scenario: a second codemod run changes nothing (idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

  @T-1383
  Scenario: the repair stage has nothing left to add (valid)
    Given the file the codemod wrote (after both runs)
    When the repair stage runs
    Then no round runs and the text is the same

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
  "import { recover } from '@better-effect/core';",
  "import type { Op } from '@better-effect/core';",
  '',
  'export class Boom {',
  "  readonly name = 'Boom';",
  '}',
  'export class Missing {',
  "  readonly name = 'Missing';",
  '}',
  'export class Late {',
  "  readonly name = 'Late';",
  '}',
  'export class Other {',
  "  readonly name = 'Other';",
  '}',
  'export class Gone {',
  "  readonly name = 'Gone';",
  '}',
  'declare const fanOut: (e: string) => Op<number[], Boom | Missing | Late, { fan: { go: number } }>;',
  'declare const lookup: (k: string) => Op<number[], Gone, { store: { get: number } }>;',
  '',
  'export const onBoom = (_: Boom) =>',
  '  Effect.gen(function* () {',
  '    return yield* Effect.fail(new Other());',
  '  });',
  '',
  'export const onMissing = (_: Missing) =>',
  '  Effect.gen(function* () {',
  "    return yield* lookup('fallback');",
  '  });',
  '',
  'export const route = Effect.fn(function* (e: string) {',
  '  const routed = yield* fanOut(e).pipe(Effect.catchTags({ Boom: onBoom, Missing: onMissing }));',
  '  return routed;',
  '});',
  '',
  'export const single = (e: string) =>',
  '  Effect.gen(function* () {',
  "    return yield* fanOut(e).pipe(Effect.catchTag('Boom', onBoom));",
  '  });',
  '',
  'export const rescued = (e: string) =>',
  '  Effect.gen(function* () {',
  '    return yield* recover(fanOut(e), { Missing: onMissing });',
  '  });',
  '',
];

const CHECK = [
  "import type { Deps, ErrorOf } from '@better-effect/core';",
  "import type { Boom, Gone, Late, Missing, Other, rescued, route, single } from './a.ts';",
  '',
  'type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;',
  'type Fan = { fan: { go: number } };',
  'type Store = { store: { get: number } };',
  'type R = ReturnType<typeof route>;',
  'type S = ReturnType<typeof single>;',
  'type C = ReturnType<typeof rescued>;',
  '',
  'export const routeErrors: Same<ErrorOf<R>, Late | Other | Gone> = true;',
  'export const routeDeps: Same<Deps<R>, Fan & Store> = true;',
  'export const singleErrors: Same<ErrorOf<S>, Missing | Late | Other> = true;',
  'export const singleDeps: Same<Deps<S>, Fan> = true;',
  'export const rescuedErrors: Same<ErrorOf<C>, Boom | Late | Gone> = true;',
  'export const rescuedDeps: Same<Deps<C>, Fan & Store> = true;',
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

describe('codemod over generators recovering an op through named handlers', () => {
  it('[T-1383] the multi-pass codemod writes the handler entries and the file type-checks', async () => {
    const { first, errors, tsc } = await migrated();
    expect(errors).toEqual([]);
    expect(first).not.toContain('typeof recover');
    expect(tsc).toBe('');
  });

  it('[T-1383] a second codemod run changes nothing', async () => {
    const { first, second } = await migrated();
    expect(second).toBe(first);
  });

  it('[T-1383] the repair stage has nothing left to add', async () => {
    const { first, repaired, afterRepair } = await migrated();
    expect(repaired.rounds).toBe(0);
    expect(repaired.changedFiles).toEqual([]);
    expect(afterRepair).toBe(first);
  });
});
