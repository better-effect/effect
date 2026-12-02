/*
Feature: codemod never names a body local, a callback parameter or a shadowed import in the op spec (T-1395)
  Source: ai-plans/bdd/lint/spec-body-local-names.feature.md
  As the migration CLI
  I want every name an op spec reads with `typeof` to be in scope where the spec is written
  And a callback, handler or operand named by a generator-body local or a callback parameter to add no spec entry
  So that the migrated file never refers to an unknown name, and tsc reports at most a clear `use:` item that the
    repair stage completes

  Background:
    Given a real project with the workspace packages linked, one source file with `fanOut` (errors Boom, Missing,
      Late; dep fan), `lookup` (error Gone; dep store), a list `targets` and a list `sources` of objects whose `load`
      is an op like `lookup`, and a consumer file that compares the errors and deps of each migrated op with the exact
      expected types in both directions

  @T-1395
  Scenario: the multi-pass codemod names no body local and no parameter (valid)
    Given generators that map `targets` with a body-local callback, recover `fanOut` with a body-local handler, yield
      a body-local op, map `sources` with `(s) => s.load()`, call a body local that shadows the import `lookup`, and
      an `Effect.fn` whose parameter is the callback; each also yields the module op its local stands for
    When the codemod runs to its fixpoint
    Then there is no error, no op spec names `send`, `onMissing`, `job`, `s` or the shadowed `lookup`, the `Effect.fn`
      spec keeps `typeof send`, and tsc reports only `use:` items and the consumer pins, never an unknown name

  @T-1395
  Scenario: a second codemod run changes nothing (idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

  @T-1395
  Scenario: the repair stage completes the specs and the file type-checks (valid)
    Given the file the codemod wrote (after both runs)
    When the repair stage runs
    Then it exits 0, nothing is left, the text still names no body local, and every consumer pin holds

  @T-1395
  Scenario: a body-local callback that alone brings a dep leaves a clear `use:` item (exceptional)
    Given a second project with one generator that maps `targets` with a body-local callback over `lookup` and
      yields nothing else
    When the codemod and then the repair stage run
    Then no op spec names `send`, tsc first reports only `use:` items, and after repair the only diagnostic left is
      `use: dep not declared: store`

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
  'export class Gone {',
  "  readonly name = 'Gone';",
  '}',
  'declare const fanOut: (e: string) => Op<number[], Boom | Missing | Late, { fan: { go: number } }>;',
  'declare const lookup: (k: string) => Op<number[], Gone, { store: { get: number } }>;',
  "const targets = ['a', 'b'];",
  'declare const sources: readonly { load: () => Op<number[], Gone, { store: { get: number } }> }[];',
  '',
];

const SOURCE = [
  ...PRELUDE,
  'export const viaCallback = Effect.gen(function* () {',
  "  const first = yield* lookup('first');",
  '  const send = (t: string) => lookup(t);',
  '  const sent = yield* Effect.forEach(targets, send);',
  '  return [...first, ...sent.flat()];',
  '});',
  '',
  'export const viaHandler = (e: string) =>',
  '  Effect.gen(function* () {',
  "    const first = yield* lookup('first');",
  "    const onMissing = () => lookup('again');",
  '    const routed = yield* recover(fanOut(e), { Missing: onMissing });',
  '    return [...first, ...routed];',
  '  });',
  '',
  'export const viaOperand = Effect.gen(function* () {',
  "  const first = yield* lookup('first');",
  "  const job = lookup('again');",
  '  const again = yield* job;',
  '  return [...first, ...again];',
  '});',
  '',
  'export const viaParam = Effect.gen(function* () {',
  "  const first = yield* lookup('first');",
  '  const loaded = yield* Effect.forEach(sources, (s) => s.load());',
  '  return [...first, ...loaded.flat()];',
  '});',
  '',
  'export const viaShadow = Effect.gen(function* () {',
  "  const first = yield* fanOut('first');",
  '  const lookup = (k: string) => fanOut(k);',
  "  const shadowed = yield* lookup('k');",
  '  return [...first, ...shadowed];',
  '});',
  '',
  'export const viaFnParam = Effect.fn(function* (send: (t: string) => Op<number[], Gone, { store: { get: number } }>) {',
  '  const sent = yield* Effect.forEach(targets, send);',
  '  return sent.flat();',
  '});',
  '',
];

const UNCOVERED_SOURCE = [
  ...PRELUDE,
  'export const uncovered = Effect.gen(function* () {',
  '  const send = (t: string) => lookup(t);',
  '  const sent = yield* Effect.forEach(targets, send);',
  '  return sent.flat();',
  '});',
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
  "import type { Boom, Gone, Late, Missing } from './a.ts';",
  "import type { viaCallback, viaFnParam, viaHandler, viaOperand, viaParam, viaShadow } from './a.ts';",
  'type H = ReturnType<typeof viaHandler>;',
  'type F = ReturnType<typeof viaFnParam>;',
  '',
  'export const callbackErrors: Same<ErrorOf<typeof viaCallback>, Gone> = true;',
  'export const callbackDeps: Same<Deps<typeof viaCallback>, Store> = true;',
  'export const handlerErrors: Same<ErrorOf<H>, Boom | Late | Gone> = true;',
  'export const handlerDeps: Same<Deps<H>, Fan & Store> = true;',
  'export const operandErrors: Same<ErrorOf<typeof viaOperand>, Gone> = true;',
  'export const operandDeps: Same<Deps<typeof viaOperand>, Store> = true;',
  'export const paramErrors: Same<ErrorOf<typeof viaParam>, Gone> = true;',
  'export const paramDeps: Same<Deps<typeof viaParam>, Store> = true;',
  'export const shadowErrors: Same<ErrorOf<typeof viaShadow>, Boom | Missing | Late> = true;',
  'export const shadowDeps: Same<Deps<typeof viaShadow>, Fan> = true;',
  'export const fnParamErrors: Same<ErrorOf<F>, Gone> = true;',
  'export const fnParamDeps: Same<Deps<F>, Store> = true;',
  '',
];

interface Migrated {
  readonly first: string;
  readonly second: string;
  readonly errors: readonly unknown[];
  readonly tsc: string;
  readonly repaired: RepairResult;
  readonly afterRepair: string;
  readonly tscAfterRepair: string;
}

async function tscOf(dir: string): Promise<string> {
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  return checked.stdout + checked.stderr;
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
  const tsc = await tscOf(dir);
  await runCodemod(options, realPorts);
  const second = await readFileText(dir, 'src/a.ts');
  const repaired = await repairLoop(await projectInfo(dir), realPorts);
  const afterRepair = await readFileText(dir, 'src/a.ts');
  const tscAfterRepair = await tscOf(dir);
  return { first, second, errors: one.errors, tsc, repaired, afterRepair, tscAfterRepair };
}

let pending: Promise<Migrated> | undefined;
function migrated(): Promise<Migrated> {
  pending ??= migrate(SOURCE, CHECK);
  return pending;
}

let pendingUncovered: Promise<Migrated> | undefined;
function migratedUncovered(): Promise<Migrated> {
  pendingUncovered ??= migrate(UNCOVERED_SOURCE, PINS_HEAD);
  return pendingUncovered;
}

/** The `error TSnnnn: <message>` texts of a tsc output, one per diagnostic. */
function messagesOf(tsc: string): readonly string[] {
  return [...tsc.matchAll(/error TS\d+: (.*)/g)].map(([, message]) => message ?? '');
}

/** The `op<...>` text of the op that `name` is migrated to (its spec); empty when the op has no spec. */
function specOf(text: string, name: string): string {
  const from = text.indexOf(`export const ${name} =`);
  const start = text.indexOf('op<', from);
  const end = text.indexOf(`>('${name}')`, from);
  return from < 0 || start < 0 || end < start ? '' : text.slice(start, end + 1);
}

/** Specs of the migrated generators, by name. */
function specsOf(text: string): Readonly<Record<string, string>> {
  const names = ['viaCallback', 'viaHandler', 'viaOperand', 'viaParam', 'viaShadow', 'viaFnParam'];
  return Object.fromEntries(names.map((name) => [name, specOf(text, name)]));
}

/** True when a spec names no out-of-scope local: the body locals, the callback parameter and the shadowing `lookup`. */
function namesNoLocal(specs: Readonly<Record<string, string>>): boolean {
  return (
    !/typeof (send|onMissing|job|s)\b/.test(
      [specs['viaCallback'], specs['viaHandler'], specs['viaOperand'], specs['viaParam']].join(
        '\n',
      ),
    ) && !(specs['viaShadow'] ?? '').includes('typeof lookup')
  );
}

const USE_OR_PIN = /use: (error|dep) not declared|Type 'true' is not assignable/;

describe('codemod over generators whose callbacks, handlers and operands are body locals or parameters', () => {
  it(
    '[T-1395] the multi-pass codemod names no body local and no parameter (valid)',
    async () => {
      const { first, errors, tsc } = await migrated();
      expect(errors).toEqual([]);
      const specs = specsOf(first);
      expect(Object.values(specs).filter((spec) => spec === '')).toEqual([]);
      expect(namesNoLocal(specs)).toBe(true);
      expect(specs['viaFnParam']).toContain('typeof send');
      expect(specs['viaHandler']).toContain('Deps<ReturnType<typeof fanOut>>');
      for (const message of messagesOf(tsc)) expect(message).toMatch(USE_OR_PIN);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1395] a second codemod run changes nothing',
    async () => {
      const { first, second } = await migrated();
      expect(second).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1395] the repair stage completes the specs and the file type-checks',
    async () => {
      const { repaired, afterRepair, tscAfterRepair } = await migrated();
      expect(repaired.exitCode).toBe(0);
      expect(repaired.remaining).toEqual([]);
      expect(namesNoLocal(specsOf(afterRepair))).toBe(true);
      expect(tscAfterRepair).toBe('');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1395] a body-local callback that alone brings a dep leaves a clear use item (exceptional)',
    async () => {
      const { first, errors, tsc, repaired, afterRepair } = await migratedUncovered();
      expect(errors).toEqual([]);
      expect(specOf(first, 'uncovered')).not.toMatch(/typeof send\b/);
      expect(messagesOf(tsc).length).toBeGreaterThan(0);
      for (const message of messagesOf(tsc))
        expect(message).toMatch(/use: (error|dep) not declared/);
      expect(specOf(afterRepair, 'uncovered')).not.toMatch(/typeof send\b/);
      expect(repaired.exitCode).toBe(3);
      expect(repaired.remaining.map((diagnostic) => diagnostic.message)).toEqual([
        expect.stringContaining('use: dep not declared: store'),
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
