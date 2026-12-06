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

const GENERATOR_READS = [
  ...HEADER,
  `export const c = Effect.runSync(${MAKE});`,
  `export const d = ${MAKE_WITH}.pipe(Effect.runSync);`,
  'export const main = Effect.gen(function* () {',
  "  const a = yield* Cache.get(c, 'a');",
  "  const b = yield* Cache.get(d, 'b');",
  '  return a + b;',
  '});',
  '',
].join('\n');

const FLAT_MAPS = [
  ...HEADER,
  'export const first = Effect.gen(function* () {',
  `  return yield* Effect.flatMap(${MAKE}, (cache) => Cache.get(cache, 'a'));`,
  '});',
  'export const second = Effect.gen(function* () {',
  `  return yield* Effect.flatMap(${MAKE_WITH}, (cache) => Cache.get(cache, 'b'));`,
  '});',
  'export const third = Effect.gen(function* () {',
  `  return yield* ${MAKE}.pipe(Effect.flatMap((cache) => Cache.get(cache, 'c')));`,
  '});',
  '',
].join('\n');

const RUNTIME_READS = [
  "import { Cache, Context, Effect, Layer, ManagedRuntime } from 'effect';",
  'declare const fetchItem: (key: string) => Effect.Effect<number, Error>;',
  "class Db extends Context.Tag('Db')<Db, { readonly get: (key: string) => Effect.Effect<number> }>() {}",
  'const layer = Layer.succeed(Db, { get: () => Effect.succeed(1) });',
  'const rt = ManagedRuntime.make(layer);',
  `export const c = rt.runSync(${MAKE});`,
  "export const out = rt.runPromise(Cache.get(c, 'a'));",
  'export const main = async () => {',
  `  const local = await rt.runPromise(${MAKE_WITH});`,
  "  return await rt.runPromise(Cache.get(local, 'b'));",
  '};',
  '',
].join('\n');

const UNNAMED = [
  ...HEADER,
  'export const block = Effect.gen(function* () {',
  "  return yield* Effect.flatMap(Cache.make({ lookup: (key: string) => { return fetchItem(key); }, capacity: 10 }), (cache) => Cache.get(cache, 'a'));",
  '});',
  'export const more = Effect.gen(function* () {',
  `  return yield* Effect.flatMap(${MAKE}, (cache) => Effect.map(Cache.get(cache, 'b'), (n) => n + 1));`,
  '});',
  '',
].join('\n');

const MEMBER_PATH = [
  ...HEADER,
  'export const main = (caches: { readonly a: unknown }) => Effect.gen(function* () {',
  "  return yield* Cache.get(caches.a, 'k');",
  '});',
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

describe('codemod over a fallible cache lookup (T-1400)', () => {
  it('[T-1400] a generator reading module caches built by a runner declares the lookup failure and type-checks', async () => {
    const { dir, text } = await migrate('src/gen.ts', GENERATOR_READS);
    expect(opLine(text, 'main')).toContain(
      "op<{ errors: ErrorOf<ReturnType<typeof c>> | ErrorOf<ReturnType<typeof d>>; deps: Deps<ReturnType<typeof c>> & Deps<ReturnType<typeof d>> }>('main')",
    );
    expect(text).toContain("await use(c('a'))");
    expect(text).toContain("await use(d('b'))");
    expect(text).not.toContain("from 'effect'");
    await expectCleanAndStable(dir, 'src/gen.ts', text);
  }, 120_000);

  it('[T-1400] a flatMap over a construction in a generator declares the lookup failure and type-checks', async () => {
    const { dir, text } = await migrate('src/flat.ts', FLAT_MAPS);
    for (const name of ['first', 'second', 'third']) {
      expect(opLine(text, name)).toContain(
        `op<{ errors: ErrorOf<ReturnType<typeof fetchItem>>; deps: Deps<ReturnType<typeof fetchItem>> }>('${name}')`,
      );
    }
    expect(text).toContain("((cache) => cache('a'))(memo(");
    expect(text).not.toContain('flatMap');
    expect(text).not.toContain("from 'effect'");
    await expectCleanAndStable(dir, 'src/flat.ts', text);
  }, 120_000);

  it('[T-1400] the run wrapper of a ManagedRuntime read declares the lookup failure and type-checks', async () => {
    const { dir, text } = await migrate('src/runtime.ts', RUNTIME_READS);
    expect(text).toContain("op<{ errors: ErrorOf<ReturnType<typeof c>> }>('runtime_L7')");
    expect(text).toContain("provide(c('a'), await use(rt.deps))");
    expect(text).toContain("op<{ errors: ErrorOf<ReturnType<typeof local>> }>('runtime_L10')");
    expect(text).toContain("provide(local('b'), await use(rt.deps))");
    expect(text).not.toContain('rt.runPromise');
    await expectCleanAndStable(dir, 'src/runtime.ts', text);
  }, 120_000);

  it('[T-1400] a lookup the spec cannot name keeps the gap visible', async () => {
    const { dir, text } = await migrate('src/unnamed.ts', UNNAMED);
    expect(opLine(text, 'block')).toContain("op('block')");
    expect(opLine(text, 'more')).toContain("op('more')");
    const checked = await typecheck(dir);
    expect(checked.code).not.toBe(0);
    expect(checked.output).toContain(NOT_DECLARED);
    await expectStable(dir, 'src/unnamed.ts', text);
  }, 120_000);

  it('[T-1400] a read of a member path cache is left as before and the run does not throw', async () => {
    const { text, result } = await migrate('src/member.ts', MEMBER_PATH);
    expect(result.errors).toStrictEqual([]);
    expect(text).not.toContain('errors: ErrorOf<ReturnType<typeof caches');
    expect(text).toContain("op('main')");
  }, 120_000);
});
