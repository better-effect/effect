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
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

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
  const one = await promiseOfOp(runCodemod(options, realPorts));
  const first = await readFileText(dir, 'src/a.ts');
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  await promiseOfOp(runCodemod(options, realPorts));
  const second = await readFileText(dir, 'src/a.ts');
  const repaired = await promiseOfOp(repairLoop(await projectInfo(dir), realPorts));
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

describe('codemod over generators yielding Effect-form combinator operands', () => {
  it(
    '[T-1370] the multi-pass codemod writes the operand entries and the file type-checks',
    async () => {
      const { first, errors, tsc } = await migrated();
      expect(errors).toStrictEqual([]);
      expect(first).not.toContain('typeof all');
      expect(first).not.toContain('typeof recover');
      expect(tsc).toBe('');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[T-1370] the repair stage has nothing left to add', async () => {
    const { first, repaired, afterRepair } = await migrated();
    expect(repaired.rounds).toBe(0);
    expect(repaired.changedFiles).toStrictEqual([]);
    expect(afterRepair).toBe(first);
  });

  it('[T-1370] a second codemod run changes nothing', async () => {
    const { first, second } = await migrated();
    expect(second).toBe(first);
  });
});
