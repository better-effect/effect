/*
Feature: codemod declares the errors and deps of inline-arrow `recover` / catchTags handlers in the op spec (T-1389)
  Source: ai-plans/bdd/lint/migrate-gen-inline-recover-handlers.feature.md
  As the migration CLI
  I want a generator that yields `op.pipe(Effect.catchTags({ A: (e) => onA(e) }))`,
    `op.pipe(Effect.catchTag('A', (e) => onA(e)))` or `recover(op, { A: () => lookup(k) })` to declare what the inline
    handlers add, when the arrow body names only module-level functions
  And a handler that calls a local of the generator body to keep the fallback, which names nothing out of scope
  So that the common Effect style leaves nothing undeclared, and the repair stage completes what cannot be spelled

  Background:
    Given a real project with the workspace packages linked, one source file with `fanOut` (errors Boom, Missing,
      Late; dep fan), `lookup` (error Gone; dep store) and a handler `onBoom` (a generator that fails with a new
      `Other`), and a consumer file that compares the errors and deps of each migrated op with the exact expected
      types in both directions

  @T-1389
  Scenario: the multi-pass codemod writes the inline handler entries and the file type-checks (valid)
    Given three generators that recover `fanOut` through inline arrows calling `onBoom` and `lookup`
    When the codemod runs to its fixpoint
    Then there is no error, the text names no `typeof recover` and tsc reports nothing

  @T-1389
  Scenario: a second codemod run changes nothing (idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

  @T-1389
  Scenario: the repair stage has nothing left to add (valid)
    Given the file the codemod wrote (after both runs)
    When the repair stage runs
    Then no round runs and the text is the same

  @T-1389
  Scenario: a handler calling a local of the generator body keeps the fallback (invalid)
    Given a second project with two generators whose catchTags handler calls `again`, a local arrow over `lookup`;
      `covered` also yields `lookup` itself, `uncovered` does not
    When the codemod runs to its fixpoint
    Then there is no error, the text never names `typeof again`, and tsc reports only undeclared errors and deps of
      `use` (and the consumer pins), never an unknown name

  @T-1389
  Scenario: the repair stage adds the error tags and stops at a dep only the local brings (exceptional)
    Given the file the codemod wrote for the second project
    When the repair stage runs
    Then the text still never names `typeof again`, `covered` type-checks against its pins, and the only diagnostic
      left is `use: dep not declared: store` in `uncovered`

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
  PIPELINE_TEST_TIMEOUT_MS,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const PRELUDE = [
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
];

const SOURCE = [
  ...PRELUDE,
  'export const route = Effect.fn(function* (e: string) {',
  '  const routed = yield* fanOut(e).pipe(',
  "    Effect.catchTags({ Boom: (b) => onBoom(b), Missing: () => lookup('fallback') }),",
  '  );',
  '  return routed;',
  '});',
  '',
  'export const single = (e: string) =>',
  '  Effect.gen(function* () {',
  "    return yield* fanOut(e).pipe(Effect.catchTag('Boom', (b) => onBoom(b)));",
  '  });',
  '',
  'export const rescued = (e: string) =>',
  '  Effect.gen(function* () {',
  "    return yield* recover(fanOut(e), { Missing: () => lookup('fallback') });",
  '  });',
  '',
];

const LOCAL_SOURCE = [
  ...PRELUDE,
  'export const covered = (e: string) =>',
  '  Effect.gen(function* () {',
  "    const first = yield* lookup('first');",
  "    const again = () => lookup('again');",
  '    const routed = yield* fanOut(e).pipe(Effect.catchTags({ Missing: () => again() }));',
  '    return [...first, ...routed];',
  '  });',
  '',
  'export const uncovered = (e: string) =>',
  '  Effect.gen(function* () {',
  "    const again = () => lookup('again');",
  '    return yield* fanOut(e).pipe(Effect.catchTags({ Missing: () => again() }));',
  '  });',
  '',
];

const PINS_HEAD = [
  "import type { Deps, ErrorOf } from '@better-effect/core';",
  'type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;',
  'type Fan = { fan: { go: number } };',
  'type Store = { store: { get: number } };',
];

const CHECK = [
  ...PINS_HEAD,
  "import type { Boom, Gone, Late, Missing, Other, rescued, route, single } from './a.ts';",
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

const LOCAL_CHECK = [
  ...PINS_HEAD,
  "import type { Boom, Gone, Late, covered } from './a.ts';",
  'type V = ReturnType<typeof covered>;',
  '',
  'export const coveredErrors: Same<ErrorOf<V>, Boom | Late | Gone> = true;',
  'export const coveredDeps: Same<Deps<V>, Fan & Store> = true;',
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

async function migrate(source: readonly string[], check: readonly string[]): Promise<Migrated> {
  const dir = await makeProject({
    'src/a.ts': source.join('\n'),
    'src/check.ts': check.join('\n'),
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
  pending ??= migrate(SOURCE, CHECK);
  return pending;
}

let pendingLocal: Promise<Migrated> | undefined;
function migratedLocal(): Promise<Migrated> {
  pendingLocal ??= migrate(LOCAL_SOURCE, LOCAL_CHECK);
  return pendingLocal;
}

/** The `error TSnnnn: <message>` texts of a tsc output, one per diagnostic. */
function messagesOf(tsc: string): readonly string[] {
  return [...tsc.matchAll(/error TS\d+: (.*)/g)].map(([, message]) => message ?? '');
}

describe('codemod over generators recovering an op through inline-arrow handlers', () => {
  it(
    '[T-1389] the multi-pass codemod writes the inline handler entries and the file type-checks',
    async () => {
      const { first, errors, tsc } = await migrated();
      expect(errors).toEqual([]);
      expect(first).not.toContain('typeof recover');
      expect(tsc).toBe('');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1389] a second codemod run changes nothing',
    async () => {
      const { first, second } = await migrated();
      expect(second).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1389] the repair stage has nothing left to add',
    async () => {
      const { first, repaired, afterRepair } = await migrated();
      expect(repaired.rounds).toBe(0);
      expect(repaired.changedFiles).toEqual([]);
      expect(afterRepair).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1389] a handler calling a local of the generator body keeps the fallback (invalid)',
    async () => {
      const { first, errors, tsc } = await migratedLocal();
      expect(errors).toEqual([]);
      expect(first).not.toContain('typeof again');
      const messages = messagesOf(tsc);
      expect(messages.length).toBeGreaterThan(0);
      for (const message of messages) {
        expect(message).toMatch(/use: (error|dep) not declared|Type 'true' is not assignable/);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1389] the repair stage adds the error tags and stops at a dep only the local brings (exceptional)',
    async () => {
      const { afterRepair, repaired } = await migratedLocal();
      expect(afterRepair).not.toContain('typeof again');
      expect(repaired.exitCode).toBe(3);
      expect(repaired.remaining.map((diagnostic) => diagnostic.file)).toEqual(['src/a.ts']);
      expect(repaired.remaining.map((diagnostic) => diagnostic.message)).toEqual([
        expect.stringContaining('use: dep not declared: store'),
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
