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

const SOURCE = [
  "import { Effect } from 'effect';",
  "import { op, recover } from '@better-effect/core';",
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
  'declare const onGone: (_: Gone) => Op<number, never, { c: number }>;',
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
  'export const valueOnMissing = (_: Missing) => [0];',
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
  '    return yield* recover(fanOut(e), { Missing: valueOnMissing });',
  '  });',
  '',
  'export const guarded = Effect.gen(function* () {',
  '  return yield* Effect.catchTag(',
  "    op<{ errors: Gone; deps: { a: number } | { b: number } }>('inner')(async () => 1),",
  "    'Gone',",
  '    onGone,',
  '  );',
  '});',
  '',
];

const CHECK = [
  "import type { Deps, ErrorOf } from '@better-effect/core';",
  "import type { Boom, Gone, guarded, Late, Missing, Other, rescued, route, single } from './a.ts';",
  '',
  'type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;',
  'type Fan = { fan: { go: number } };',
  'type Store = { store: { get: number } };',
  'type R = ReturnType<typeof route>;',
  'type S = ReturnType<typeof single>;',
  'type C = ReturnType<typeof rescued>;',
  'type G = typeof guarded;',
  '',
  'export const routeErrors: Same<ErrorOf<R>, Late | Other | Gone> = true;',
  'export const routeDeps: Same<Deps<R>, Fan & Store> = true;',
  'export const singleErrors: Same<ErrorOf<S>, Missing | Late | Other> = true;',
  'export const singleDeps: Same<Deps<S>, Fan> = true;',
  'export const rescuedErrors: Same<ErrorOf<C>, Boom | Late> = true;',
  'export const rescuedDeps: Same<Deps<C>, Fan> = true;',
  'export const guardedErrors: Same<ErrorOf<G>, Gone> = true;',
  'export const guardedDeps: Same<Deps<G>, ({ a: number } | { b: number }) & { c: number }> = true;',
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

let pending: Promise<Migrated> | undefined;
async function migrated(): Promise<Migrated> {
  pending ??= migrate();
  return pending;
}

describe('codemod over generators recovering an op through named handlers', () => {
  it(
    '[T-1383] [regression] the multi-pass codemod writes the handler entries and the file type-checks',
    async () => {
      const { first, errors, tsc } = await migrated();
      expect(errors).toStrictEqual([]);
      expect(first).not.toContain('typeof recover');
      expect(tsc).toBe('');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[T-1383] [regression] a second codemod run changes nothing', async () => {
    const { first, second } = await migrated();
    expect(second).toBe(first);
  });

  it('[T-1383] [regression] the repair stage has nothing left to add', async () => {
    const { first, repaired, afterRepair } = await migrated();
    expect(repaired.rounds).toBe(0);
    expect(repaired.changedFiles).toStrictEqual([]);
    expect(afterRepair).toBe(first);
  });

  it('[T-494-14] a recovered inline operand over one error class writes flat parts', async () => {
    const { first } = await migrated();
    expect(first).toContain(
      "errors: Exclude<Gone, { readonly name: 'Gone' }> | ErrorOf<ReturnType<typeof onGone>> | Gone; deps: ({ a: number } | { b: number }) & Deps<ReturnType<typeof onGone>> }>('guarded')",
    );
  });
});
