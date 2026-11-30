/*
Feature: the multi-pass codemod migrates the statements of ops whose use is aliased or renamed (T-1413)
  As the migration CLI
  I want the rules that read `use` (clock movers, exit, cache construction) to find it under the name the op body binds it to
  So that a nested op whose context migrate-gen renamed to `use2` (T-1391) and an already migrated op that destructures `{ use: step }` are migrated like a plain `{ use }` op, and the result type-checks

  Background:
    Given a real project with the workspace packages linked
    And one source file with an outer generator and a nested generator that runs `Effect.exit` and reads it with `Exit.isFailure`
    And in the same file an already migrated op `async ({ use: step })` that holds a `Cache.make(...)` with a time to live, `TestClock.adjust(...)` of a file level `fakeClock(...)`, and the same `Effect.exit` with its kind checks
    And the real lint plugin with every migrate rule

  @T-1413
  Scenario: the nested op and the aliased op are migrated through their own names (valid)
    When the codemod runs to a fixed point
    Then there is no error, the nested op reads its context as `use: use2` and settles through `use2(settle(poll))`, the aliased op settles through `step(settle(poll))` and moves the clock with `clock.advance(2_000)`, the cache is a module level `memo(...)`, and no `Effect.exit`, `Exit.isFailure`, `TestClock.adjust` or `Cache.make` is left

  @T-1413
  Scenario: a second run changes nothing (idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

  @T-1413
  Scenario: the migrated file type-checks (valid)
    Given the file after both runs
    When tsc checks the project
    Then it reports nothing

  @T-1413
  Scenario: the outer op keeps its own use and the nested op does not call it (exceptional)
    Given the same file
    When the codemod runs
    Then the outer body still reads `await use(poll)` and `await use(inner)`, and the nested body holds no `use(` call

Unit tests are generated from this BDD description.
*/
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
} from './support/project.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const SOURCE = [
  "import { Cache, Cause, Duration, Effect, Exit, TestClock } from 'effect';",
  "import { op } from '@better-effect/core';",
  "import type { Op } from '@better-effect/core';",
  "import { fakeClock } from '@better-effect/test';",
  '',
  'declare const poll: Op<number, never, {}>;',
  'declare function report(x: unknown): void;',
  'declare const fetchItem: (key: string) => Op<number, never, {}>;',
  '',
  'const clock = fakeClock({ now: 0 });',
  '',
  'export const outer = Effect.gen(function* () {',
  '  const first = yield* poll;',
  '  const inner = Effect.gen(function* () {',
  '    const exit = yield* Effect.exit(poll);',
  '    if (Exit.isFailure(exit)) report(Cause.squash(exit.cause));',
  '    return first;',
  '  });',
  '  return yield* inner;',
  '});',
  '',
  "export const aliased = op('aliased')(async ({ use: step }) => {",
  '  const items = await step(',
  '    Cache.make({ lookup: (key: string) => fetchItem(key), capacity: 10, timeToLive: Duration.minutes(1) }),',
  '  );',
  '  await step(TestClock.adjust(Duration.seconds(2)));',
  '  const exit = await step(Effect.exit(poll));',
  '  if (Exit.isFailure(exit)) report(Cause.squash(exit.cause));',
  '  return items;',
  '});',
  '',
].join('\n');

interface Migrated {
  readonly errors: readonly unknown[];
  readonly first: string;
  readonly second: string;
  readonly tsc: string;
}

async function tscOf(dir: string): Promise<string> {
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  return checked.stdout + checked.stderr;
}

async function migrate(): Promise<Migrated> {
  const dir = await makeProject({ 'src/a.ts': SOURCE, 'package.json': '{"type":"module"}' });
  await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
  const options = { cwd: dir, files: ['src/a.ts'], plugin: await loadRealPlugin() };
  const run = await runCodemod(options, realPorts);
  const first = await readFileText(dir, 'src/a.ts');
  const tsc = await tscOf(dir);
  await runCodemod(options, realPorts);
  return { errors: run.errors, first, second: await readFileText(dir, 'src/a.ts'), tsc };
}

let pending: Promise<Migrated> | undefined;
function migrated(): Promise<Migrated> {
  pending ??= migrate();
  return pending;
}

/** Text of the nested op `inner`: from its declaration to the closing of the outer body. */
function nestedText(text: string): string {
  const from = text.indexOf('const inner =');
  return text.slice(from, text.indexOf('return await use(inner)', from));
}

describe('codemod over ops whose use is aliased or renamed (T-1413)', () => {
  it('[T-1413] the nested op and the aliased op are migrated through their own names (valid)', async () => {
    const { errors, first } = await migrated();
    expect(errors).toEqual([]);
    expect(nestedText(first)).toContain('{ use: use2 }');
    expect(nestedText(first)).toContain('const exit = await use2(settle(poll));');
    expect(first).toContain('const exit = await step(settle(poll));');
    expect(first).toContain('await clock.advance(2_000);');
    expect(first).toContain('const items = memo(');
    expect(first).not.toContain('Effect.exit');
    expect(first).not.toContain('Exit.isFailure');
    expect(first).not.toContain('TestClock.adjust');
    expect(first).not.toContain('Cache.make');
  });

  it('[T-1413] a second run changes nothing (idempotent)', async () => {
    const { first, second } = await migrated();
    expect(second).toBe(first);
  });

  it('[T-1413] the migrated file type-checks (valid)', async () => {
    expect((await migrated()).tsc).toBe('');
  });

  it('[T-1413] the outer op keeps its own use and the nested op does not call it (exceptional)', async () => {
    const { first } = await migrated();
    expect(first).toContain('const first = await use(poll);');
    expect(first).toContain('return await use(inner);');
    expect(nestedText(first)).not.toMatch(/\buse\(/);
  });
});
