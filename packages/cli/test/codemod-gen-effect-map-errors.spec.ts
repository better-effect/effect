/*
Feature: the codemod declares the errors and deps of `Effect.map` / `Effect.as` operands in the op spec (T-1417)
  Source: ai-plans/bdd/cli/codemod-gen-effect-map-errors.feature.md (found by T-1403)
  As the migration CLI
  I want a generator that yields `Effect.map(op, f)`, `Effect.as(op, v)` or a pipe of `Effect.map` steps over a
    fallible op to declare the error and the dep of that op in its spec
  So that a mapped op leaves nothing undeclared and the repair stage has no round to run

  Background:
    Given a real project with the workspace packages linked, one source file with the op `lookup` (error `Gone`, dep
      `store`), five generators (`Effect.map(lookup('k'), f)`, `Effect.as(lookup('k'), 1)`,
      `pipe(lookup('k'), Effect.map(f))`, `lookup('k').pipe(Effect.map(f))` and a two-step data-first pipe) and a
      consumer file that compares the errors and deps of each migrated op with the exact expected types in both
      directions

  @T-1417
  Scenario: the multi-pass codemod writes the entries and the file type-checks (valid)
    When the codemod runs to its fixpoint
    Then there is no error, the text has no `pipe`, no `typeof pipe` and no import from 'effect', and tsc reports nothing

  @T-1417
  Scenario: a second codemod run changes nothing (idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

  @T-1417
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
  "import { Effect, pipe } from 'effect';",
  "import type { Op } from '@better-effect/core';",
  '',
  'export class Gone {',
  "  readonly name = 'Gone';",
  '}',
  'declare const lookup: (k: string) => Op<number, Gone, { store: { get: number } }>;',
  '',
  'export const direct = Effect.gen(function* () {',
  "  return yield* Effect.map(lookup('k'), (x) => x + 1);",
  '});',
  '',
  'export const valued = Effect.gen(function* () {',
  "  return yield* Effect.as(lookup('k'), 'done');",
  '});',
  '',
  'export const data = Effect.gen(function* () {',
  "  return yield* pipe(lookup('k'), Effect.map((x) => x + 1));",
  '});',
  '',
  'export const method = Effect.gen(function* () {',
  "  return yield* lookup('k').pipe(Effect.map((x) => x + 1));",
  '});',
  '',
  'export const steps = Effect.gen(function* () {',
  "  const n = yield* pipe(lookup('k'), Effect.map((x) => x + 1), Effect.map((x) => x * 2));",
  '  return n;',
  '});',
  '',
];

const CHECK = [
  "import type { Deps, ErrorOf } from '@better-effect/core';",
  "import type { Gone, data, direct, method, steps, valued } from './a.ts';",
  '',
  'type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;',
  'type Store = { store: { get: number } };',
  '',
  'export const directErrors: Same<ErrorOf<typeof direct>, Gone> = true;',
  'export const directDeps: Same<Deps<typeof direct>, Store> = true;',
  'export const valuedErrors: Same<ErrorOf<typeof valued>, Gone> = true;',
  'export const valuedDeps: Same<Deps<typeof valued>, Store> = true;',
  'export const dataErrors: Same<ErrorOf<typeof data>, Gone> = true;',
  'export const dataDeps: Same<Deps<typeof data>, Store> = true;',
  'export const methodErrors: Same<ErrorOf<typeof method>, Gone> = true;',
  'export const methodDeps: Same<Deps<typeof method>, Store> = true;',
  'export const stepsErrors: Same<ErrorOf<typeof steps>, Gone> = true;',
  'export const stepsDeps: Same<Deps<typeof steps>, Store> = true;',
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

describe('codemod over generators that yield a mapped fallible op', () => {
  it('[T-1417] the multi-pass codemod writes the entries and the file type-checks', async () => {
    const { first, errors, tsc } = await migrated();
    expect(errors).toEqual([]);
    expect(first).not.toMatch(/\bpipe\b/);
    expect(first).not.toContain('typeof pipe');
    expect(first).not.toContain("from 'effect'");
    expect(tsc).toBe('');
  }, 120_000);

  it('[T-1417] a second codemod run changes nothing', async () => {
    const { first, second } = await migrated();
    expect(second).toBe(first);
  }, 120_000);

  it('[T-1417] the repair stage has nothing left to add', async () => {
    const { first, repaired, afterRepair } = await migrated();
    expect(repaired.rounds).toBe(0);
    expect(repaired.changedFiles).toEqual([]);
    expect(afterRepair).toBe(first);
  }, 120_000);
});
