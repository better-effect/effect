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
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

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
  const one = await promiseOfOp(runCodemod(options, realPorts));
  expect(one.errors).toStrictEqual([]);
  const first = await readFileText(dir, 'src/a.ts');
  const two = await promiseOfOp(runCodemod(options, realPorts));
  expect(two.errors).toStrictEqual([]);
  const second = await readFileText(dir, 'src/a.ts');
  const result = await promiseOfOp(
    check(await projectInfo(dir), { strict: false, json: false }, realPorts),
  );
  const handles = result.findings.filter((finding) => finding.rule === HANDLE_RULE).length;
  return { first, second, handles };
}

describe('codemod keeps handles out of op bodies', () => {
  it(
    '[T-1334] a cache built in a layer that reads other services passes the handle check',
    async () => {
      const { first, handles } = await migrate(LAYER_AND_RUN);
      expect(first).toContain('memo(');
      expect(first).not.toContain('await use(memo(');
      expect(handles).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1334] a layer provided to a run at module level is wired in front of the run',
    async () => {
      const { first } = await migrate(LAYER_AND_RUN);
      expect(first).toContain('const plainLoggerWiring = wire(plainLogger');
      expect(first.indexOf('const plainLoggerWiring')).toBeLessThan(first.indexOf('await run('));
      expect(first).toContain('await use(plainLoggerWiring)');
      expect(first).not.toContain('use(wire(');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1334] a second run changes nothing',
    async () => {
      const { first, second } = await migrate(LAYER_AND_RUN);
      expect(second).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1334] a cache built in a plain op that reads a service is still reported (exceptional)',
    async () => {
      const { first, handles } = await migrate(PLAIN_OP);
      expect(first).toContain('memo(');
      expect(handles).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
