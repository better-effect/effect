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
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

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
  "    const fanned = yield* recover(fanOut('x'), { Boom: () => [1] });",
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
  const one = await promiseOfOp(runCodemod(options, realPorts));
  const first = await readFileText(dir, 'src/a.ts');
  await promiseOfOp(runCodemod(options, realPorts));
  const second = await readFileText(dir, 'src/a.ts');
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  return { first, second, errors: one.errors, tsc: checked.stdout + checked.stderr };
}

describe('codemod over a generator yielding generic core combinator calls', () => {
  it(
    '[T-1362] [regression] the spec reads the operand ops and the consumer type-checks',
    async () => {
      const { first, errors, tsc } = await migrate();
      expect(errors).toStrictEqual([]);
      expect(first).not.toContain('typeof all');
      expect(first).not.toContain('typeof recover');
      expect(tsc).toBe('');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1362] [regression] a second run changes nothing',
    async () => {
      const { first, second } = await migrate();
      expect(second).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
