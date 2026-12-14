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

const FIXTURES = [
  "import { Clock, Effect, Layer } from 'effect';",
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
  'export function adapters() {',
  "  return Layer.mergeAll(Layer.succeed(Greeter, { greet: () => 'hello' }), fixedClock(NOW_MS));",
  '}',
  '',
].join('\n');

const CHECK = [
  "import { run, unwrap } from '@better-effect/core';",
  "import { wire } from '@better-effect/wire';",
  "import { adapters } from './fixtures.ts';",
  '',
  'const deps = unwrap(await run(wire(adapters())));',
  'console.log(JSON.stringify({ greeting: deps.greeter.greet(), now: deps.clock.now() }));',
  '',
].join('\n');

async function migrate(): Promise<{
  readonly dir: string;
  readonly first: string;
  readonly second: string;
}> {
  const dir = await makeProject({ 'src/fixtures.ts': FIXTURES });
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: ['src/fixtures.ts'], plugin };
  expect((await promiseOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
  const first = await readFileText(dir, 'src/fixtures.ts');
  expect((await promiseOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
  return { dir, first, second: await readFileText(dir, 'src/fixtures.ts') };
}

describe('codemod over a pinned-clock harness', () => {
  it(
    '[T-1333] the migrated harness builds under wire and the clock entry reads the pinned time',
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
      expect(JSON.parse(stdout)).toStrictEqual({ greeting: 'hello', now: NOW_MS });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1333] a second run changes nothing',
    async () => {
      const { first, second } = await migrate();
      expect(second).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1333] the clock stays out of the spread and the entry is left for the run (exceptional)',
    async () => {
      const { first } = await migrate();
      expect(first).not.toContain('...fixedClock(');
      expect(first).toContain('clock: () => fixedClock(NOW_MS)');
      expect(first).toContain("fakeClock({ now: nowMs, sleep: 'real' })");
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
