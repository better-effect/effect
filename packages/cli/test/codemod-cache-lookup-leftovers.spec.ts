import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import type { CodemodResult } from '../src/codemod.ts';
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

const HEADER = [
  "import { Cache, Effect } from 'effect';",
  'declare const fetchItem: (key: string) => Effect.Effect<number, Error>;',
];

const MAKE = 'Cache.make({ lookup: (key: string) => fetchItem(key), capacity: 10 })';
const MAKE_WITH = 'Cache.makeWith((key: string) => fetchItem(key), { capacity: 4 })';

const LOCAL_CACHES = [
  ...HEADER,
  'export const main = Effect.gen(function* () {',
  `  const c = yield* ${MAKE};`,
  "  const a = yield* Cache.get(c, 'a');",
  "  return a + (yield* Cache.get(c, 'b'));",
  '});',
  'export const mapped = Effect.gen(function* () {',
  `  const d = yield* Effect.map(${MAKE_WITH}, (cache) => cache);`,
  "  return yield* Cache.get(d, 'x');",
  '});',
  '',
].join('\n');

const RUNTIME_FLAT_MAPS = [
  "import { Cache, Context, Effect, Layer, ManagedRuntime } from 'effect';",
  'declare const fetchItem: (key: string) => Effect.Effect<number, Error>;',
  "class Db extends Context.Tag('Db')<Db, { readonly get: (key: string) => Effect.Effect<number> }>() {}",
  'const layer = Layer.succeed(Db, { get: () => Effect.succeed(1) });',
  'const rt = ManagedRuntime.make(layer);',
  `export const out = rt.runPromise(Effect.flatMap(${MAKE}, (cache) => Cache.get(cache, 'a')));`,
  'export const main = async () => {',
  "  return await rt.runPromise(Effect.flatMap(Cache.makeWith(fetchItem, { capacity: 4 }), (cache) => Cache.get(cache, 'b')));",
  '};',
  '',
].join('\n');

const PATH_LOOKUPS = [
  ...HEADER,
  'declare const api: { readonly fetchItem: (key: string) => Effect.Effect<number, Error> };',
  'export const a = Effect.runSync(Cache.makeWith(fetchItem, { capacity: 4 }));',
  'export const b = Effect.runSync(Cache.make({ lookup: fetchItem, capacity: 4 }));',
  'export const e = Effect.runSync(Cache.make({ lookup: api.fetchItem, capacity: 4 }));',
  'export const main = Effect.gen(function* () {',
  "  return (yield* Cache.get(a, 'x')) + (yield* Cache.get(b, 'y')) + (yield* Cache.get(e, 'z'));",
  '});',
  '',
].join('\n');

const UNNAMEABLE = [
  ...HEADER,
  'declare const loads: { readonly a: (key: string) => Effect.Effect<number, Error> };',
  "export const c = Effect.runSync(Cache.make({ lookup: loads['a'], capacity: 4 }));",
  '',
].join('\n');

const HANDLER = [
  "import { Effect, Layer, ManagedRuntime } from 'effect';",
  'declare const handler: (ids: string[]) => Effect.Effect<number, Error>;',
  'const rt = ManagedRuntime.make(Layer.empty);',
  "export const out = rt.runPromise(handler(['a']));",
  '',
].join('\n');

interface Migrated {
  readonly dir: string;
  readonly text: string;
  readonly result: CodemodResult;
}

async function codemod(dir: string, file: string): Promise<CodemodResult> {
  return runCodemod({ cwd: dir, files: [file], plugin: await loadRealPlugin() }, realPorts);
}

async function migrate(file: string, source: string): Promise<Migrated> {
  const dir = await makeProject({ [file]: source, 'package.json': '{"type":"module"}' });
  await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
  const result = await codemod(dir, file);
  expect(result.errors).toStrictEqual([]);
  return { dir, text: await readFileText(dir, file), result };
}

async function typecheck(dir: string): Promise<{ code: number; output: string }> {
  const ran = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  return { code: ran.code, output: ran.stdout + ran.stderr };
}

/** A second run over the migrated file changes nothing. */
async function expectStable(dir: string, file: string, text: string): Promise<void> {
  const again = await codemod(dir, file);
  expect(again.changedFiles).toStrictEqual([]);
  expect(await readFileText(dir, file)).toBe(text);
}

/** The output type-checks (`tsc --noEmit` prints nothing) and a second run changes nothing. */
async function expectCleanAndStable(dir: string, file: string, text: string): Promise<void> {
  const checked = await typecheck(dir);
  expect(checked.output).toBe('');
  expect(checked.code).toBe(0);
  await expectStable(dir, file, text);
}

/** The op declarations of a migrated file: `export const <name> = op...('<name>')`. */
function opLine(text: string, name: string): string {
  const line = text.split('\n').find((row) => row.startsWith(`export const ${name} = op`));
  return line ?? '';
}

const NOT_DECLARED = 'use: error not declared';

describe('codemod over the cache lookup leftovers (T-1414)', () => {
  it('[T-1414] a generator reading body-local caches declares the lookup failure and type-checks', async () => {
    const { dir, text } = await migrate('src/local.ts', LOCAL_CACHES);
    expect(opLine(text, 'main')).toContain(
      "op<{ errors: ErrorOf<ReturnType<typeof c>>; deps: Deps<ReturnType<typeof c>> }>('main')",
    );
    expect(opLine(text, 'mapped')).toContain(
      "op<{ errors: ErrorOf<ReturnType<typeof d>>; deps: Deps<ReturnType<typeof d>> }>('mapped')",
    );
    expect(text).toContain("await use(c('a'))");
    expect(text).not.toContain("from 'effect'");
    await expectCleanAndStable(dir, 'src/local.ts', text);
  }, 120_000);

  it('[T-1414] a runtime run of a flatMap over a construction becomes a wrapper around the memo and type-checks', async () => {
    const { dir, text } = await migrate('src/runtime.ts', RUNTIME_FLAT_MAPS);
    expect(text).toContain("op<{ errors: ErrorOf<ReturnType<typeof fetchItem>> }>('runtime_L6')");
    expect(text).toContain("op<{ errors: ErrorOf<ReturnType<typeof fetchItem>> }>('runtime_L8')");
    expect(text).toContain("((cache) => cache('a'))(memo(");
    expect(text).toContain("((cache) => cache('b'))(memo(");
    expect(text).not.toContain('flatMap');
    expect(text).not.toContain('Cache.make');
    expect(text).not.toContain('rt.runPromise');
    await expectCleanAndStable(dir, 'src/runtime.ts', text);
  }, 120_000);

  it('[T-1414] a lookup that is a function reference gets a typed key parameter and type-checks', async () => {
    const { dir, text } = await migrate('src/paths.ts', PATH_LOOKUPS);
    const typedFetch = 'memo((k: Parameters<typeof fetchItem>[0]) => fetchItem(k)';
    expect(text.split(typedFetch)).toHaveLength(3);
    expect(text).toContain('memo((k: Parameters<typeof api.fetchItem>[0]) => api.fetchItem(k)');
    expect(text).not.toContain('memo((k) =>');
    await expectCleanAndStable(dir, 'src/paths.ts', text);
  }, 120_000);

  it('[T-1414] a reference the key type cannot be read from stays a visible fallback', async () => {
    const { dir, text, result } = await migrate('src/unnameable.ts', UNNAMEABLE);
    expect(text).toContain("Cache.make({ lookup: loads['a'], capacity: 4 })");
    expect(text).not.toContain('memo(');
    const residual = result.residual.map((site) => `${site.rule}:${site.messageId}`);
    expect(residual).toContain('migrate-cache:fallbackCacheShape');
    await expectStable(dir, 'src/unnameable.ts', text);
  }, 120_000);

  it('[T-1414] another services wrapper still carries no spec and tsc shows the gap', async () => {
    const { dir, text } = await migrate('src/handler.ts', HANDLER);
    expect(text).toContain("op('handler_L4')");
    expect(text).not.toContain('errors: ErrorOf');
    const checked = await typecheck(dir);
    expect(checked.code).not.toBe(0);
    expect(checked.output).toContain(NOT_DECLARED);
    await expectStable(dir, 'src/handler.ts', text);
  }, 120_000);
});
