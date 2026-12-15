import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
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

const run = promisify(execFile);
const NOW_MS = 1_800_000_000_000;

const HANDLER = [
  "import { Clock, Effect, Layer, ManagedRuntime } from 'effect';",
  '',
  'export const routeWebhook = (event: string): Effect.Effect<{ readonly event: string; readonly now: number }> =>',
  '  Effect.map(Clock.currentTimeMillis, (now) => ({ event, now }));',
  '',
  'export function makeHandler<E>(',
  '  layer: Layer.Layer<never, E>,',
  '): (event: string) => Promise<{ readonly event: string; readonly now: number }> {',
  '  const runtime = ManagedRuntime.make(layer);',
  '  return (event) => runtime.runPromise(routeWebhook(event));',
  '}',
  '',
].join('\n');

const fixtures = (withClock: boolean): string =>
  [
    "import { Clock, Effect, Layer } from 'effect';",
    "import { makeHandler } from './handler.ts';",
    '',
    'declare const Greeter: unknown;',
    `export const NOW_MS = ${String(NOW_MS)};`,
    '',
    '/** Wall time pinned at `nowMs`; sleeps and monotonic time stay real. */',
    'export const fixedClock = (nowMs: number) =>',
    '  Layer.effect(',
    '    Clock.Clock,',
    '    Effect.map(Clock.Clock, (real) => ({',
    '      currentTimeMillisUnsafe: () => nowMs,',
    '      currentTimeMillis: Effect.succeed(nowMs),',
    '      currentTimeNanosUnsafe: () => BigInt(nowMs) * 1_000_000n,',
    '      currentTimeNanos: Effect.succeed(BigInt(nowMs) * 1_000_000n),',
    '      monotonicTimeNanosUnsafe: () => real.monotonicTimeNanosUnsafe(),',
    '      monotonicTimeNanos: real.monotonicTimeNanos,',
    '      sleep: (duration) => real.sleep(duration),',
    '    })),',
    '  );',
    '',
    'export function makeFixture() {',
    withClock
      ? "  const adapters = Layer.mergeAll(Layer.succeed(Greeter, { greet: () => 'hello' }), fixedClock(NOW_MS));"
      : "  const adapters = Layer.mergeAll(Layer.succeed(Greeter, { greet: () => 'hello' }));",
    '  const handler = makeHandler(adapters);',
    '  return { handler };',
    '}',
    '',
  ].join('\n');

const CHECK = [
  "import { makeFixture } from './fixtures.ts';",
  '',
  'const { handler } = makeFixture();',
  "console.log(JSON.stringify(await handler('evt')));",
  '',
].join('\n');

async function migrate(withClock = true): Promise<{
  readonly dir: string;
  readonly handler: string;
  readonly fixtures: string;
  readonly second: string;
}> {
  const dir = await makeProject({
    'src/handler.ts': HANDLER,
    'src/fixtures.ts': fixtures(withClock),
  });
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: ['src/handler.ts', 'src/fixtures.ts'], plugin };
  expect((await promiseOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
  const handler = await readFileText(dir, 'src/handler.ts');
  const first = await readFileText(dir, 'src/fixtures.ts');
  expect((await promiseOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
  return {
    dir,
    handler,
    fixtures: first,
    second:
      (await readFileText(dir, 'src/handler.ts')) + (await readFileText(dir, 'src/fixtures.ts')),
  };
}

describe('codemod over a handler module and a pinned-clock fixture module', () => {
  it(
    '[T-1360] the migrated handler answers with the pinned time',
    async () => {
      const { dir } = await migrate();
      await linkWorkspace(dir, ['core', 'wire', 'test']);
      await writeFile(join(dir, 'package.json'), JSON.stringify({ type: 'module' }));
      await writeFile(join(dir, 'src/check.ts'), CHECK);
      const { stdout } = await run(
        process.execPath,
        ['--conditions=@better-effect/source', 'src/check.ts'],
        { cwd: dir },
      );
      expect(JSON.parse(stdout)).toStrictEqual({ event: 'evt', now: NOW_MS });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1360] a second run changes nothing',
    async () => {
      const { handler, fixtures: first, second } = await migrate();
      expect(second).toBe(handler + first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1360] a handler factory that nobody gives a clock keeps its signature (invalid input)',
    async () => {
      const { handler, fixtures: migrated } = await migrate(false);
      expect(handler).not.toContain('clock');
      expect(migrated).not.toContain('clock');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1360] the clock entry is passed to the factory, not left in the deps map (exceptional)',
    async () => {
      const { fixtures: migrated } = await migrate();
      expect(migrated).not.toContain('clock: () => fixedClock(NOW_MS)');
      expect(migrated).toContain('{ clock: fixedClock(NOW_MS) }');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
