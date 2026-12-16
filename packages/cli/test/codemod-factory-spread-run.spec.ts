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

const SERVICE = [
  "import { Context, Effect } from 'effect';",
  '',
  'export class Feed extends Context.Service<Feed, {',
  '  readonly list: Effect.Effect<readonly string[], never>;',
  '  readonly add: (item: string) => Effect.Effect<void, never>;',
  "}>()('app/Feed') {}",
  '',
  'export const sync = (extra: string) =>',
  '  Effect.gen(function* () {',
  '    const feed = yield* Feed;',
  '    const items = yield* feed.list;',
  '    yield* feed.add(extra);',
  '    return items.length;',
  '  });',
  '',
].join('\n');

const HARNESS = [
  "import { Effect, Layer, Logger } from 'effect';",
  "import { Feed, sync } from './feed.ts';",
  '',
  'export function fakes(items: string[] = []) {',
  '  const logs: string[] = [];',
  '  const layer = Layer.mergeAll(',
  '    Layer.succeed(Feed, { list: Effect.succeed(items), add: (i) => Effect.sync(() => void i) }),',
  '    Logger.layer([Logger.make(({ message }) => logs.push(String(message)))]),',
  '  );',
  '  const run = (extra: string) => Effect.runPromise(sync(extra).pipe(Effect.provide(layer)));',
  '  return { logs, run };',
  '}',
  '',
].join('\n');

const LOG = [
  'export const consoleLogger = () => ({',
  '  debug: (_m: string) => undefined,',
  '  info: (_m: string) => undefined,',
  '  warn: (_m: string) => undefined,',
  '  error: (_m: string) => undefined,',
  '});',
  '',
].join('\n');

const CHECK = [
  "import { fakes } from './harness.ts';",
  '',
  "console.log(JSON.stringify({ count: await fakes(['a', 'b']).run('c') }));",
  '',
].join('\n');

const FILES = ['src/feed.ts', 'src/harness.ts'];

async function migrate(): Promise<{
  readonly dir: string;
  readonly first: string;
  readonly second: string;
}> {
  const dir = await makeProject({
    'src/feed.ts': SERVICE,
    'src/harness.ts': HARNESS,
    'src/migrated/log.ts': LOG,
  });
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: FILES, plugin };
  expect((await promiseOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
  const first = await readFileText(dir, 'src/harness.ts');
  expect((await promiseOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
  return { dir, first, second: await readFileText(dir, 'src/harness.ts') };
}

describe('codemod over a harness whose layer map holds a spread', () => {
  it(
    '[T-1351] the migrated harness runs and the member op reads the items',
    async () => {
      const { dir } = await migrate();
      await linkWorkspace(dir, ['core', 'wire']);
      await writeFile(join(dir, 'package.json'), JSON.stringify({ type: 'module' }));
      await writeFile(join(dir, 'src/check.ts'), CHECK);
      const { stdout } = await run(
        process.execPath,
        ['--conditions=@better-effect/source', 'src/check.ts'],
        { cwd: dir },
      );
      expect(JSON.parse(stdout)).toStrictEqual({ count: 2 });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1351] a second run changes nothing',
    async () => {
      const { first, second } = await migrate();
      expect(second).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1351] the map is built by wire and not handed over as deps (exceptional)',
    async () => {
      const { first } = await migrate();
      expect(first).toContain('wire(layer');
      expect(first).not.toContain('(sync(extra), layer)');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
