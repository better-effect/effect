/*
Feature: codemod keeps cache and wire handles out of op bodies (T-1334, router upgrade T-852 run 2)
  As the migration CLI
  I want a cache built in a layer and a module-level run of a layer to migrate to code that the check accepts
  So that the migrated router has no `no-handle-in-op-body` finding that only a hand edit could remove

  Background:
    Given a real project with one source file, the real lint plugin and the real check

  @T-1334 @router:src/secrets.ts:26
  Scenario: a cache built in a layer that reads other services is created once per wiring
    Given secrets.ts holds a service whose `Layer.effect` reads two services and builds `Cache.makeWith` over one of them
    When the codemod runs
    Then the memo is created in the body of the op that the factory returns (it reads the deps, so it cannot move to module level)
    And `check` reports no `no-handle-in-op-body` finding for the file

  @T-1334 @router:src/cli/ensure-endpoint.ts:143
  Scenario: a layer provided to a run at module level is wired in front of the run
    Given ensure-endpoint.ts holds `Effect.runPromiseExit(main.pipe(Effect.provide(plainLogger)))` at module level
    When the codemod runs
    Then a module-level `const plainLoggerWiring = wire(plainLogger, ...)` stands in front of the `run` call and the wrapper op reads `plainLoggerWiring.deps`
    And no `wire(` call is left inside an op body, and `check` reports no `no-handle-in-op-body` finding

  @T-1334
  Scenario: a second run changes nothing (idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

  @T-1334
  Scenario: a cache built in a plain op that reads a service is still reported (exceptional)
    Given a plain `Effect.gen` that reads a service and builds `Cache.makeWith` over it, outside any layer
    When the codemod runs
    Then the memo stays in the op body and `check` reports one `no-handle-in-op-body` finding: the user builds it in a `wire` factory by hand

Unit tests are generated from this BDD description.
*/
import { afterAll, describe, expect, it } from '@rstest/core';
import { check } from '../src/check.ts';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const HANDLE_RULE = '@better-effect/no-handle-in-op-body';

const LAYER_AND_RUN = [
  "import { Cache, Context, Duration, Effect, Exit, Layer } from 'effect';",
  '',
  "export class Store extends Context.Service<Store, { readonly read: (id: string) => Effect.Effect<string, Error> }>()('Store') {}",
  "export class Settings extends Context.Service<Settings, { readonly ttlMs: number }>()('Settings') {}",
  "export class Secret extends Context.Service<Secret, { readonly get: Effect.Effect<string, Error> }>()('Secret') {",
  '  static readonly layer = Layer.effect(',
  '    this,',
  '    Effect.gen(function* () {',
  '      const settings = yield* Settings;',
  '      const store = yield* Store;',
  '      const cache = yield* Cache.makeWith((id: string) => store.read(id), {',
  '        capacity: 1,',
  '        timeToLive: (exit) => (Exit.isSuccess(exit) ? Duration.millis(settings.ttlMs) : Duration.zero),',
  '      });',
  "      return { get: Cache.get(cache, 'k') };",
  '    }),',
  '  );',
  '}',
  '',
  'const plainLogger = Layer.succeed(Settings, { ttlMs: 5 });',
  'const main = Effect.gen(function* () {',
  '  const s = yield* Secret;',
  '  return yield* s.get;',
  '});',
  'const exit = await Effect.runPromiseExit(main.pipe(Effect.provide(plainLogger)));',
  'console.log(Exit.isFailure(exit));',
  '',
].join('\n');

const PLAIN_OP = [
  "import { Cache, Context, Duration, Effect } from 'effect';",
  '',
  "export class Store extends Context.Service<Store, { readonly read: (id: string) => Effect.Effect<string, Error> }>()('Store') {}",
  '',
  'export const lookup = Effect.gen(function* () {',
  '  const store = yield* Store;',
  '  const cache = yield* Cache.makeWith((id: string) => store.read(id), {',
  '    capacity: 1,',
  '    timeToLive: () => Duration.seconds(1),',
  '  });',
  "  return yield* Cache.get(cache, 'k');",
  '});',
  '',
].join('\n');

async function migrate(source: string): Promise<{
  readonly first: string;
  readonly second: string;
  readonly handles: number;
}> {
  const dir = await makeProject({
    'src/a.ts': source,
    'package.json': JSON.stringify({ name: 'fixture', dependencies: {} }),
  });
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: ['src/a.ts'], plugin };
  const one = await runCodemod(options, realPorts);
  expect(one.errors).toEqual([]);
  const first = await readFileText(dir, 'src/a.ts');
  const two = await runCodemod(options, realPorts);
  expect(two.errors).toEqual([]);
  const second = await readFileText(dir, 'src/a.ts');
  const result = await check(await projectInfo(dir), { strict: false, json: false }, realPorts);
  const handles = result.findings.filter((finding) => finding.rule === HANDLE_RULE).length;
  return { first, second, handles };
}

describe('codemod keeps handles out of op bodies', () => {
  it('[T-1334] a cache built in a layer that reads other services passes the handle check', async () => {
    const { first, handles } = await migrate(LAYER_AND_RUN);
    expect(first).toContain('memo(');
    expect(first).not.toContain('await use(memo(');
    expect(handles).toBe(0);
  });

  it('[T-1334] a layer provided to a run at module level is wired in front of the run', async () => {
    const { first } = await migrate(LAYER_AND_RUN);
    expect(first).toContain('const plainLoggerWiring = wire(plainLogger');
    expect(first.indexOf('const plainLoggerWiring')).toBeLessThan(first.indexOf('await run('));
    expect(first).toContain('plainLoggerWiring.deps');
    expect(first).not.toContain('use(wire(');
  });

  it('[T-1334] a second run changes nothing', async () => {
    const { first, second } = await migrate(LAYER_AND_RUN);
    expect(second).toBe(first);
  });

  it('[T-1334] a cache built in a plain op that reads a service is still reported (exceptional)', async () => {
    const { first, handles } = await migrate(PLAIN_OP);
    expect(first).toContain('memo(');
    expect(handles).toBe(1);
  });
});
