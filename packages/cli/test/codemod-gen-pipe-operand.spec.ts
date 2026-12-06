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

const MAKE = 'Cache.make({ lookup: (key: string) => fetchItem(key), capacity: 10 })';

const CACHE_FORMS = [
  "import { Cache, Effect, pipe } from 'effect';",
  'declare const fetchItem: (key: string) => Effect.Effect<number, Error>;',
  'export const first = Effect.gen(function* () {',
  `  const getA = yield* pipe(${MAKE}, Effect.map((cache) => (key: string) => Cache.get(cache, key)));`,
  "  return yield* getA('a');",
  '});',
  'export const second = Effect.gen(function* () {',
  `  const getB = yield* ${MAKE}.pipe(Effect.map((cache) => (key: string) => Cache.get(cache, key)));`,
  "  return yield* getB('b');",
  '});',
  '',
].join('\n');

const OP_PIPELINES = [
  "import { Effect, pipe } from 'effect';",
  'declare const job: Effect.Effect<number>;',
  'export const data = Effect.gen(function* () {',
  '  return yield* pipe(job, Effect.map((x) => x + 1));',
  '});',
  'export const method = Effect.gen(function* () {',
  '  return yield* job.pipe(Effect.map((x) => x + 1));',
  '});',
  'export const dataSteps = Effect.gen(function* () {',
  '  const n = yield* pipe(job, Effect.map((x) => x + 1), Effect.map((x) => x * 2));',
  '  return n;',
  '});',
  'export const methodSteps = Effect.gen(function* () {',
  '  const n = yield* job.pipe(Effect.map((x) => x + 1), Effect.map((x) => x * 2));',
  '  return n;',
  '});',
  '',
].join('\n');

const RECOVERED = [
  "import { Effect, pipe } from 'effect';",
  "import type { Op } from '@better-effect/core';",
  'export class Boom {',
  "  readonly name = 'Boom';",
  '}',
  'declare const fanOut: (e: string) => Op<number, Boom, { fan: { go: number } }>;',
  'declare const onBoom: (e: Boom) => Op<number>;',
  'export const data = (e: string) =>',
  '  Effect.gen(function* () {',
  "    return yield* pipe(fanOut(e), Effect.catchTag('Boom', onBoom));",
  '  });',
  'export const method = (e: string) =>',
  '  Effect.gen(function* () {',
  "    return yield* fanOut(e).pipe(Effect.catchTag('Boom', onBoom));",
  '  });',
  '',
].join('\n');

const OWN_FUNCTION = [
  "import { Effect, pipe } from 'effect';",
  'declare const job: Effect.Effect<number>;',
  'declare const mine: (e: Effect.Effect<number>) => Effect.Effect<number>;',
  'export const data = Effect.gen(function* () {',
  '  return yield* pipe(job, mine);',
  '});',
  'export const method = Effect.gen(function* () {',
  '  return yield* job.pipe(mine);',
  '});',
  '',
].join('\n');

const FALLIBLE = [
  "import { Effect, pipe } from 'effect';",
  'declare const job: Effect.Effect<number, Error>;',
  'export const data = Effect.gen(function* () {',
  '  return yield* pipe(job, Effect.map((x) => x + 1));',
  '});',
  '',
].join('\n');

const PATH_CALLBACK = [
  "import { Effect } from 'effect';",
  'declare const load: (n: number) => Effect.Effect<number>;',
  'declare const handler: (n: number) => Effect.Effect<string>;',
  'export const main = Effect.gen(function* () {',
  '  return yield* Effect.flatMap(load(1), handler);',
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

/** The output type-checks and a second run over it changes nothing. */
async function expectCleanAndStable(dir: string, file: string, text: string): Promise<void> {
  const checked = await typecheck(dir);
  expect(checked.output).toBe('');
  expect(checked.code).toBe(0);
  await expectStable(dir, file, text);
}

/** No trace of the `pipe` function, of a type query on it or of the `effect` module is left. */
function expectNoPipe(text: string): void {
  expect(text).not.toMatch(/\bpipe\b/);
  expect(text).not.toContain('typeof pipe');
  expect(text).not.toContain("from 'effect'");
}

/** The sites the run left for the user, as `rule:messageId`. */
function residualOf(result: CodemodResult): string[] {
  return result.residual.map((site) => `${site.rule}:${site.messageId}`);
}

describe('codemod over generators that yield a pipeline (T-1403)', () => {
  it('[T-1403] pipe(Cache.make(...), Effect.map(f)) in a generator becomes a module-level memo like the method form', async () => {
    const { dir, text } = await migrate('src/cache.ts', CACHE_FORMS);
    expect(text).toContain('\nconst getA = ((cache) => (key: string) => cache(key))(memo(');
    expect(text).toContain('\nconst getB = ((cache) => (key: string) => cache(key))(memo(');
    expect(text).toContain('errors: ErrorOf<ReturnType<typeof getA>>');
    expect(text).toContain('errors: ErrorOf<ReturnType<typeof getB>>');
    expectNoPipe(text);
    await expectCleanAndStable(dir, 'src/cache.ts', text);
  }, 120_000);

  it('[T-1403] pipelines over an op are unfolded into the op body and leave no pipe import', async () => {
    const { dir, text } = await migrate('src/ops.ts', OP_PIPELINES);
    expect(text).toContain('await use(map(job, (x) => x + 1))');
    expect(text).toContain('await use(map(map(job, (x) => x + 1), (x) => x * 2))');
    expectNoPipe(text);
    await expectCleanAndStable(dir, 'src/ops.ts', text);
  }, 120_000);

  it('[T-1403] a pipeline that recovers by a named handler is typed from the handler', async () => {
    const { dir, text } = await migrate('src/recovered.ts', RECOVERED);
    expect(
      text.match(/Exclude<ErrorOf<ReturnType<typeof fanOut>>, \{ readonly name: 'Boom' \}>/g),
    ).toHaveLength(2);
    expect(text).toContain('ErrorOf<ReturnType<typeof onBoom>>');
    expectNoPipe(text);
    await expectCleanAndStable(dir, 'src/recovered.ts', text);
  }, 120_000);

  it('[T-1403] a pipeline over an own function is left for the user', async () => {
    const { dir, text, result } = await migrate('src/own.ts', OWN_FUNCTION);
    expect(text).toContain('yield* pipe(job, mine)');
    expect(text).toContain('yield* job.pipe(mine)');
    expect(text).not.toContain('typeof pipe');
    expect(text).not.toContain('op(');
    expect(residualOf(result).sort()).toStrictEqual([
      'migrate-gen:fallbackYield',
      'migrate-gen:fallbackYield',
      'migrate-imports:fallbackModule',
      'migrate-pipe:manualPipeArg',
    ]);
    await expectStable(dir, 'src/own.ts', text);
  }, 120_000);

  it('[T-1403] a fallible operand declares its error for Effect.map and the output type-checks', async () => {
    const { dir, text } = await migrate('src/fallible.ts', FALLIBLE);
    expectNoPipe(text);
    expect(text).toContain('errors: ErrorOf<typeof job>');
    await expectCleanAndStable(dir, 'src/fallible.ts', text);
  }, 120_000);

  it('[T-1403] a flatMap with a path callback does not break the run', async () => {
    const { text } = await migrate('src/flat.ts', PATH_CALLBACK);
    expect(text).not.toContain('typeof flatMap');
  }, 120_000);
});
