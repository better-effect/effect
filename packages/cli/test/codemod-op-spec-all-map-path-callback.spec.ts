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
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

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
  "import { all, op } from '@better-effect/core';",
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
  'export const optional = Effect.gen(function* () {',
  "  return yield* op<{ errors?: Boom; deps?: { optional: number } }>('optional')(async () => 1);",
  '});',
  '',
  'export const quoted = Effect.gen(function* () {',
  `  return yield* op<{ "errors": Lost; 'deps': { quoted: number } }>('quoted')(async () => 1);`,
  '});',
  '',
];

const CHECK = [
  "import type { Deps, ErrorOf, SpecDeps, SpecErrors } from '@better-effect/core';",
  "import type { Boom, Lost, optional, parity, quoted, relay, send } from './a.ts';",
  '',
  'type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;',
  'type S = ReturnType<typeof send>;',
  'type R = ReturnType<typeof relay>;',
  'type P = ReturnType<typeof parity>;',
  'type O = ReturnType<typeof optional>;',
  'type Q = ReturnType<typeof quoted>;',
  'type OptionalSpec = { errors?: Boom; deps?: { optional: number } };',
  `type QuotedSpec = { "errors": Lost; 'deps': { quoted: number } };`,
  '',
  'export const sendErrors: Same<ErrorOf<S>, Boom> = true;',
  'export const sendDeps: Same<Deps<S>, { delivery: { send: number } }> = true;',
  'export const relayErrors: Same<ErrorOf<R>, Lost> = true;',
  'export const relayDeps: Same<Deps<R>, { courier: { go: number } }> = true;',
  'export const parityErrors: Same<ErrorOf<P>, Lost> = true;',
  'export const parityDeps: Same<Deps<P>, { courier: { go: number } }> = true;',
  'export const optionalErrors: Same<ErrorOf<O>, SpecErrors<OptionalSpec>> = true;',
  'export const optionalDeps: Same<Deps<O>, SpecDeps<OptionalSpec>> = true;',
  'export const quotedErrors: Same<ErrorOf<Q>, SpecErrors<QuotedSpec>> = true;',
  'export const quotedDeps: Same<Deps<Q>, SpecDeps<QuotedSpec>> = true;',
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

const mappedSpec = (path: string): string =>
  `<{ errors: ErrorOf<ReturnType<typeof ${path}>>; deps: Deps<ReturnType<typeof ${path}>> }>`;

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
  const one = await valueOfOp(runCodemod(options, realPorts));
  const first = await readFileText(dir, 'src/a.ts');
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  await valueOfOp(runCodemod(options, realPorts));
  const second = await readFileText(dir, 'src/a.ts');
  const repaired = await valueOfOp(repairLoop(await projectInfo(dir), realPorts));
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
  const result = await valueOfOp(repairLoop(await projectInfo(dir), realPorts));
  return { result, text: await readFileText(dir, 'src/a.ts') };
}

let pending: Promise<Migrated> | undefined;
async function migrated(): Promise<Migrated> {
  pending ??= migrate();
  return pending;
}

function specOf(text: string, name: string): string | undefined {
  return new RegExp(`op(<\\{.*\\}>)\\('${name}'\\)`).exec(text)?.[1];
}

describe('codemod over generators yielding core all over a list mapped by a path callback', () => {
  it(
    '[T-1382] the multi-pass codemod writes the mapped entries and the file type-checks',
    async () => {
      const { first, errors, tsc } = await migrated();
      expect(errors).toStrictEqual([]);
      expect(first).not.toContain('typeof all');
      expect(tsc).toBe('');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[T-1382] the core form reads like the Effect form', async () => {
    const { first } = await migrated();
    expect(specOf(first, 'send')).toBe(mappedSpec('deliver'));
    expect(specOf(first, 'relay')).toBe(mappedSpec('svc.deliver'));
    expect(specOf(first, 'parity')).toBe(specOf(first, 'relay'));
  });

  it('[T-1382] the repair stage has nothing left to add', async () => {
    const { first, repaired, afterRepair } = await migrated();
    expect(repaired.rounds).toBe(0);
    expect(repaired.changedFiles).toStrictEqual([]);
    expect(afterRepair).toBe(first);
  });

  it('[T-1382] a second codemod run changes nothing', async () => {
    const { first, second } = await migrated();
    expect(second).toBe(first);
  });

  it(
    '[T-1382] repair writes the mapped entries for an already migrated op (exceptional)',
    async () => {
      const { result, text } = await repairMigrated();
      expect(specOf(text, 'fan_out')).toBe(mappedSpec('deliver'));
      expect(text).not.toContain('typeof all');
      expect(result.remaining).toStrictEqual([]);
      expect(result.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
