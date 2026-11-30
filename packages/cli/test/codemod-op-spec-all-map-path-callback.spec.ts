/*
Feature: codemod and repair declare the errors and deps of core `all(xs.map(f))` with a path callback, the same as
  `Effect.forEach(xs, f)` (T-1382)
  Source: ai-plans/bdd/lint/all-map-path-callback-spec.feature.md
  As the migration CLI
  I want a generator that yields `all(targets.map(deliver))` or `all(targets.map(svc.deliver))` to get the spec entries
    `Effect.forEach(targets, svc.deliver)` gets since T-1370
  So that the migrated file passes tsc without the repair stage, and repair reads an already migrated
    `use(all(targets.map(deliver)))` the same way

  Background:
    Given a real project with the workspace packages linked, one source file with `Effect.gen` and `Effect.fn`
      generators, and a consumer file that compares the errors and deps of each migrated op with the exact expected
      types in both directions

  @T-1382
  Scenario: the multi-pass codemod writes the mapped entries and the file type-checks (valid)
    When the codemod runs to its fixpoint
    Then there is no error, the text names no `typeof all` and tsc reports nothing

  @T-1382
  Scenario: the core form reads like the Effect form (valid)
    Given `all(targets.map(svc.deliver))` in one generator and `Effect.forEach(targets, svc.deliver)` in another
    When the codemod runs to its fixpoint
    Then both ops get the same spec text, built from `ReturnType<typeof svc.deliver>`

  @T-1382
  Scenario: the repair stage has nothing left to add (valid)
    Given the file the codemod wrote (after both runs)
    When the repair stage runs
    Then no round runs and the text is the same

  @T-1382
  Scenario: a second codemod run changes nothing (idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

  @T-1382
  Scenario: repair writes the mapped entries for an already migrated op (exceptional)
    Given `op('fan_out')(async ({ use }) => use(all(targets.map(deliver))))` with no spec
    When the repair stage runs
    Then the op gets the errors and deps of the mapped query, no `typeof all`, and repair ends clean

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

const DECLARATIONS = [
  'export class Boom {',
  "  readonly name = 'Boom';",
  '}',
  'export class Lost {',
  "  readonly name = 'Lost';",
  '}',
  'declare const deliver: (t: string) => Op<number, Boom, { delivery: { send: number } }>;',
  'declare const svc: {',
  '  readonly deliver: (t: string) => Op<number, Lost, { courier: { go: number } }>;',
  '};',
];

const SOURCE = [
  "import { Effect } from 'effect';",
  "import { all } from '@better-effect/core';",
  "import type { Op } from '@better-effect/core';",
  '',
  ...DECLARATIONS,
  '',
  'export const send = (targets: readonly string[]) =>',
  '  Effect.gen(function* () {',
  "    return yield* all(targets.map(deliver), { concurrency: 'unbounded' });",
  '  });',
  '',
  'export const relay = Effect.fn(function* (targets: readonly string[]) {',
  '  const relayed = yield* all(targets.map(svc.deliver));',
  '  return relayed;',
  '});',
  '',
  'export const parity = (targets: readonly string[]) =>',
  '  Effect.gen(function* () {',
  '    return yield* Effect.forEach(targets, svc.deliver);',
  '  });',
  '',
];

const CHECK = [
  "import type { Deps, ErrorOf } from '@better-effect/core';",
  "import type { Boom, Lost, parity, relay, send } from './a.ts';",
  '',
  'type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;',
  'type S = ReturnType<typeof send>;',
  'type R = ReturnType<typeof relay>;',
  'type P = ReturnType<typeof parity>;',
  '',
  'export const sendErrors: Same<ErrorOf<S>, Boom> = true;',
  'export const sendDeps: Same<Deps<S>, { delivery: { send: number } }> = true;',
  'export const relayErrors: Same<ErrorOf<R>, Lost> = true;',
  'export const relayDeps: Same<Deps<R>, { courier: { go: number } }> = true;',
  'export const parityErrors: Same<ErrorOf<P>, Lost> = true;',
  'export const parityDeps: Same<Deps<P>, { courier: { go: number } }> = true;',
  '',
];

const MIGRATED = [
  "import { all, op } from '@better-effect/core';",
  "import type { Op } from '@better-effect/core';",
  '',
  ...DECLARATIONS,
  '',
  'export const fanOut = (targets: readonly string[]) =>',
  "  op('fan_out')(async ({ use }) => use(all(targets.map(deliver))));",
  '',
];

const MIGRATED_CHECK = [
  "import type { Deps, ErrorOf } from '@better-effect/core';",
  "import type { Boom, fanOut } from './a.ts';",
  '',
  'type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;',
  'type F = ReturnType<typeof fanOut>;',
  '',
  'export const fanOutErrors: Same<ErrorOf<F>, Boom> = true;',
  'export const fanOutDeps: Same<Deps<F>, { delivery: { send: number } }> = true;',
  '',
];

const q = (path: string): string =>
  `Op<unknown, ErrorOf<ReturnType<typeof ${path}>>, Deps<ReturnType<typeof ${path}>>>`;
const mappedSpec = (path: string): string =>
  `<{ errors: ErrorOf<${q(path)}>; deps: Deps<${q(path)}> }>`;

interface Migrated {
  readonly first: string;
  readonly second: string;
  readonly errors: readonly unknown[];
  readonly tsc: string;
  readonly repaired: RepairResult;
  readonly afterRepair: string;
}

async function project(files: Readonly<Record<string, string>>): Promise<string> {
  const dir = await makeProject({ ...files, 'package.json': '{"type":"module"}' });
  await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
  return dir;
}

async function migrate(): Promise<Migrated> {
  const dir = await project({ 'src/a.ts': SOURCE.join('\n'), 'src/check.ts': CHECK.join('\n') });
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

interface Repaired {
  readonly result: RepairResult;
  readonly text: string;
}

async function repairMigrated(): Promise<Repaired> {
  const dir = await project({
    'src/a.ts': MIGRATED.join('\n'),
    'src/check.ts': MIGRATED_CHECK.join('\n'),
  });
  const result = await repairLoop(await projectInfo(dir), realPorts);
  return { result, text: await readFileText(dir, 'src/a.ts') };
}

let pending: Promise<Migrated> | undefined;
function migrated(): Promise<Migrated> {
  pending ??= migrate();
  return pending;
}

/** The `op<...>('name')` spec text the codemod wrote for op `name`, or undefined when it wrote none. */
function specOf(text: string, name: string): string | undefined {
  return new RegExp(`op(<\\{.*\\}>)\\('${name}'\\)`).exec(text)?.[1];
}

describe('codemod over generators yielding core all over a list mapped by a path callback', () => {
  it('[T-1382] the multi-pass codemod writes the mapped entries and the file type-checks', async () => {
    const { first, errors, tsc } = await migrated();
    expect(errors).toEqual([]);
    expect(first).not.toContain('typeof all');
    expect(tsc).toBe('');
  });

  it('[T-1382] the core form reads like the Effect form', async () => {
    const { first } = await migrated();
    expect(specOf(first, 'send')).toBe(mappedSpec('deliver'));
    expect(specOf(first, 'relay')).toBe(mappedSpec('svc.deliver'));
    expect(specOf(first, 'parity')).toBe(specOf(first, 'relay'));
  });

  it('[T-1382] the repair stage has nothing left to add', async () => {
    const { first, repaired, afterRepair } = await migrated();
    expect(repaired.rounds).toBe(0);
    expect(repaired.changedFiles).toEqual([]);
    expect(afterRepair).toBe(first);
  });

  it('[T-1382] a second codemod run changes nothing', async () => {
    const { first, second } = await migrated();
    expect(second).toBe(first);
  });

  it('[T-1382] repair writes the mapped entries for an already migrated op (exceptional)', async () => {
    const { result, text } = await repairMigrated();
    expect(specOf(text, 'fan_out')).toBe(mappedSpec('deliver'));
    expect(text).not.toContain('typeof all');
    expect(result.remaining).toEqual([]);
    expect(result.exitCode).toBe(0);
  });
});
