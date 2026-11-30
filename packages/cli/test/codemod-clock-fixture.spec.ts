/*
# Feature: codemod makes a router-shaped harness build (T-1333)

BDD: ai-plans/bdd/lint/migrate-services-clock-fixture.feature.md

the codemod makes a router-shaped harness build (cli)
  Scenario: the migrated harness runs
    Given a real project with an Effect harness that merges a service layer with a pinned-clock helper
    When the codemod runs and the migrated file is executed with the workspace packages
    Then `wire` over the harness map builds, the service answers and the clock entry reads the pinned time
    And before the fix the same run died with `wire: factories must be functions`

  Scenario: a second codemod run changes nothing (idempotent)

  Scenario: the clock entry is left in the report (exceptional)
    Given the migrated file
    Then it still holds `clock: () => fixedClock(NOW_MS)` and no `...fixedClock(`

Unit tests are generated from this BDD description.
*/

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
} from './support/project.ts';

afterAll(cleanupProjects);

const run = promisify(execFile);
const NOW_MS = 1_800_000_000_000;

// Router shape (T-852 run 2, test/fixtures.ts): a pinned-clock helper merged with a service layer.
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

// The migrated "test": build the deps over the harness map and read them.
const CHECK = [
  "import { run, unwrap } from '@better-effect/core';",
  "import { wire } from '@better-effect/wire';",
  "import { adapters } from './fixtures.ts';",
  '',
  'const deps = unwrap(await run(wire(adapters()).deps));',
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
  expect((await runCodemod(options, realPorts)).errors).toEqual([]);
  const first = await readFileText(dir, 'src/fixtures.ts');
  expect((await runCodemod(options, realPorts)).errors).toEqual([]);
  return { dir, first, second: await readFileText(dir, 'src/fixtures.ts') };
}

describe('codemod over a pinned-clock harness', () => {
  it('[T-1333] the migrated harness builds under wire and the clock entry reads the pinned time', async () => {
    const { dir } = await migrate();
    await linkWorkspace(dir, ['core', 'wire', 'test']);
    await writeFile(join(dir, 'package.json'), JSON.stringify({ type: 'module' }));
    await writeFile(join(dir, 'src/check.ts'), CHECK);
    const { stdout } = await run(
      process.execPath,
      ['--conditions=@better-effect/source', 'src/check.ts'],
      { cwd: dir },
    );
    expect(JSON.parse(stdout)).toEqual({ greeting: 'hello', now: NOW_MS });
  });

  it('[T-1333] a second run changes nothing', async () => {
    const { first, second } = await migrate();
    expect(second).toBe(first);
  });

  it('[T-1333] the clock stays out of the spread and the entry is left for the run (exceptional)', async () => {
    const { first } = await migrate();
    expect(first).not.toContain('...fixedClock(');
    expect(first).toContain('clock: () => fixedClock(NOW_MS)');
    expect(first).toContain("fakeClock({ now: nowMs, sleep: 'real' })");
  });
});
