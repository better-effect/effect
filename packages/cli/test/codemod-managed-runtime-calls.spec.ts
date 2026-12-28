import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { promisify } from 'node:util';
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
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const run = promisify(execFile);
const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const FILE = 'src/sample.ts';
const RUNTIME =
  'const rt = ManagedRuntime.make(Layer.succeed(Store, { get: (id: string) => id.length }));';
const WIRED =
  "const rt = wire({ store: (): Store => ({ get: (id: string) => id.length }) }, { onBuildFailure: 'keep' });";
const HEAD = `import { Context, Data, Effect, Exit, Layer, ManagedRuntime } from 'effect';
class Boom extends Data.TaggedError('Boom')<{ readonly id: string }> {}
class Store extends Context.Tag('Store')<Store, { readonly get: (id: string) => number }>() {}
const load = (id: string) => Effect.gen(function* () {
  const store = yield* Store;
  if (id === 'bad') return yield* Effect.fail(new Boom({ id }));
  return store.get(id);
});
${RUNTIME}
`;

const CALLS = `${HEAD}export const read = async (id: string) => {
  const exit = await rt.runPromiseExit(load(id));
  return Exit.isSuccess(exit) ? exit.value : 0;
};
export const get = async (id: string) => await rt.runPromise(load(id));
export const stop = async () => {
  await rt.dispose();
};
`;

const wrapped = (line: number): string =>
  `run(op<{ errors: ErrorOf<ReturnType<typeof load>> | ErrorOf<typeof rt> }>('sample_L${String(line)}')(async ({ use }) => use(provide(load(id), await use(rt)))), {})`;

const MIGRATED_CALLS = `${WIRED}
export const read = async (id: string) => {
  const exit = await ${wrapped(11)};
  return exit.kind === 'ok' ? exit.value : 0;
};
export const get = async (id: string) => unwrap(await ${wrapped(14)});
export const stop = async () => {
  await rt[Symbol.asyncDispose]();
};
`;

const THROWS = `${HEAD}const raw = Effect.fail('text');
const broken = Effect.die(new TypeError('broken'));
const wait = Effect.sleep(5000);
export const failed = () => rt.runPromise(raw);
export const died = () => rt.runPromise(broken);
export const waited = (signal: AbortSignal) => rt.runPromise(wait, { signal });
`;

const CHECK_CALLS = `import { get, read, stop } from './sample.ts';
const failure = await get('bad').catch((error) => error.name);
const out = [await read('abc'), await read('bad'), await get('abc'), failure];
await stop();
console.log(JSON.stringify([...out, 'stopped']));
`;

const CHECK_THROWS = `import { died, failed, waited } from './sample.ts';
const rejected = (promise) => promise.then(() => ['ok'], (e) => [e.name, e.message, e.cause]);
const signal = AbortSignal.abort(new RangeError('stop'));
console.log(JSON.stringify([await rejected(failed()), await rejected(died()), await rejected(waited(signal))]));
`;

const FORK = "rt.runFork(load('a'));";
const FORK_MESSAGE =
  '`ManagedRuntime.runFork` has no automatic migration. Fix: Rewrite it by hand: build one module-level `wire(map)` and run each op with `run(op, deps)` over the deps it builds (DL-221); see `#runtime-lazy`';

interface Migrated {
  readonly dir: string;
  readonly text: string;
  readonly result: CodemodResult;
}

async function codemod(dir: string): Promise<CodemodResult> {
  return valueOfOp(
    runCodemod({ cwd: dir, files: [FILE], plugin: await loadRealPlugin() }, realPorts),
  );
}

async function migrate(source: string): Promise<Migrated> {
  const dir = await makeProject({ [FILE]: source, 'package.json': '{"type":"module"}' });
  await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
  const result = await codemod(dir);
  expect(result.errors).toStrictEqual([]);
  return { dir, text: await readFileText(dir, FILE), result };
}

async function typecheck(dir: string): Promise<{ code: number; output: string }> {
  const ran = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  return { code: ran.code, output: ran.stdout + ran.stderr };
}

async function printed(dir: string, check: string): Promise<unknown> {
  await writeFile(join(dir, 'src/check.ts'), check);
  const { stdout } = await run(
    process.execPath,
    ['--conditions=@better-effect/source', 'src/check.ts'],
    { cwd: dir, timeout: 20_000 },
  );
  return JSON.parse(stdout);
}

const fromRuntime = (text: string): string => text.slice(Math.max(0, text.indexOf('const rt = ')));

const generic = (failure: string): string =>
  `${HEAD}export const go = <A>(program: Effect.Effect<A, ${failure}>) => rt.runPromise(program);\n`;

async function expectTypedGeneric(failure: string): Promise<void> {
  const { dir, text } = await migrate(generic(failure));
  expect(text).toContain('provide(program, await use(rt))');
  expect(text).not.toContain('rt.runPromise');
  expect(await typecheck(dir)).toStrictEqual({ code: 0, output: '' });
}

describe('codemod over the calls of a managed runtime', () => {
  it(
    '[RTC-20] [regression] runPromiseExit, runPromise and dispose are rewritten, type-check and stay on a second run @DL-294',
    async () => {
      const { dir, text, result } = await migrate(CALLS);
      expect(fromRuntime(text)).toBe(MIGRATED_CALLS);
      expect(result.residual).toStrictEqual([]);
      expect(await typecheck(dir)).toStrictEqual({ code: 0, output: '' });
      const again = await codemod(dir);
      expect(again.changedFiles).toStrictEqual([]);
      expect(await readFileText(dir, FILE)).toBe(text);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RTC-21] [regression] the migrated calls run, and a failure that is an Error rejects as that error',
    async () => {
      const { dir, text } = await migrate(CALLS);
      expect(text).not.toContain("from 'effect'");
      expect(await printed(dir, CHECK_CALLS)).toStrictEqual([3, 0, 3, 'Boom', 'stopped']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RTC-22] [regression] a raw failure, a defect and an abort reject with the values that the guide lists',
    async () => {
      const { dir } = await migrate(THROWS);
      expect(await typecheck(dir)).toStrictEqual({ code: 0, output: '' });
      expect(await printed(dir, CHECK_THROWS)).toStrictEqual([
        ['UnwrapError', 'unwrap: typed failure', 'text'],
        ['TypeError', 'broken', null],
        ['RangeError', 'stop', null],
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RTC-23] [regression] a runFork leaves the runtime as it is and the report names the call and the fix',
    async () => {
      const { text, result } = await migrate(`${HEAD}${FORK}\n`);
      expect(fromRuntime(text)).toBe(`${RUNTIME}\n${FORK}\n`);
      const findings = result.residual.map((site) => [site.rule, site.messageID, site.message]);
      expect(findings).toStrictEqual([['migrate-services', 'fallbackRuntimeMember', FORK_MESSAGE]]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RTC-24][regression] a generic parameter that cannot fail is run with no type error',
    async () => {
      await expectTypedGeneric('never');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RTC-25] [regression] a generic parameter that can fail is run with no type error',
    async () => {
      await expectTypedGeneric('Boom');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
