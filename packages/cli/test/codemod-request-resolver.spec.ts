import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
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

const execute = promisify(execFile);
const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const FILE = 'src/users.ts';
const EXPECTED_RESULTS = '["Ann","failure","Cy"]';

const lines = (...rows: string[]): string => `${rows.join('\n')}\n`;

const LOAD = lines(
  "import { NamedError, err, ok } from '@better-effect/core';",
  "import type { Op, Result, RunContext } from '@better-effect/core';",
  '',
  "export class NotFound extends NamedError('NotFound')<{ readonly id: string }> {}",
  'export const seen: unknown[] = [];',
  "const NAMES = new Map([['a', 'Ann'], ['c', 'Cy']]);",
  '',
  'const answerOf = (id: string): Result<string, NotFound> => {',
  '  const name = NAMES.get(id);',
  '  return name === undefined ? err(new NotFound({ id })) : ok(name);',
  '};',
  '',
  'export const nameOf = (id: string): Op<string, NotFound> => async () => answerOf(id);',
  '',
  'export const load = (id: string): Op<string, NotFound> => async () => {',
  '  seen.push(id);',
  '  return answerOf(id);',
  '};',
  '',
  'export const loadWithContext =',
  '  (id: string): Op<string, NotFound> =>',
  '  async (_deps: unknown, ctx?: RunContext) => {',
  '    seen.push([String(ctx?.clock?.now()), String(ctx?.random?.())]);',
  '    return answerOf(id);',
  '  };',
  '',
  'export const noteBatch = (ids: readonly string[]): Op<number> => async () => {',
  '  seen.push(ids);',
  '  return ok(ids.length);',
  '};',
);

const mainOf = (runArguments: string, extra: string): string =>
  lines(
    "import { run } from '@better-effect/core';",
    extra,
    "import { seen } from './load.ts';",
    "import { getUser } from './users.ts';",
    '',
    `const results = await Promise.all(['a', 'b', 'c'].map((id) => run(getUser(id)${runArguments})));`,
    "console.log(JSON.stringify(results.map((r) => (r.kind === 'ok' ? r.value : r.kind))));",
    'console.log(JSON.stringify(seen));',
  );

const MAIN = mainOf('', '');

const imported = (name: string): string => `import { ${name} } from './load.ts';`;
const EFFECT = "import { Effect, Request, RequestResolver } from 'effect';";
const DURATION_EFFECT = "import { Duration, Effect, Request, RequestResolver } from 'effect';";
const GET_USER = 'export const getUser = (id: string) => Effect.request({ id }, UserResolver);';
const PLAIN_TYPE = 'interface GetUser { readonly id: string }';

const loaderCalling = (load: string): string =>
  `RequestResolver.makeBatched((requests: ReadonlyArray<GetUser>) => Effect.forEach(requests, (request) => Request.completeEffect(request, ${load}(request.id))))`;

const perKey = (load: string, effectImport = EFFECT, resolver = loaderCalling(load)): string =>
  lines(
    effectImport,
    imported(load),
    '',
    PLAIN_TYPE,
    `const UserResolver = ${resolver};`,
    GET_USER,
  );

const bulk = (wrap: (resolver: string) => string): string =>
  lines(
    EFFECT,
    "import { nameOf, noteBatch } from './load.ts';",
    '',
    PLAIN_TYPE,
    `const UserResolver = ${wrap(
      'RequestResolver.makeBatched((requests: ReadonlyArray<GetUser>) => Effect.gen(function* () { yield* noteBatch(requests.map((request) => request.id)); yield* Effect.forEach(requests, (request) => Request.completeEffect(request, nameOf(request.id))); }))',
    )};`,
    GET_USER,
  );

const written = (load: string, options = ''): string =>
  `const UserResolver = batch((requests: readonly GetUser[], context) => run(allSettled(requests.map((request) => ${load}(request.id)), { concurrency: 1 }), {}, context)${options});`;

const linesWith = (text: string, words: string): readonly string[] =>
  text.split('\n').filter((line) => line.includes(words));

function idsAt(result: CodemodResult, text: string, words: string): readonly string[] {
  const rows = text.split('\n');
  return result.residual
    .filter((site) => site.file === FILE && rows[site.line - 1]?.includes(words) === true)
    .map((site) => `${site.rule}/${site.messageID}`);
}

async function migrate(source: string, main = MAIN) {
  const dir = await makeProject({
    'src/load.ts': LOAD,
    'src/main.ts': main,
    [FILE]: source,
    'package.json': '{"type":"module"}',
  });
  await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: [FILE], plugin };
  const first = await valueOfOp(runCodemod(options, realPorts));
  expect(first.errors).toStrictEqual([]);
  return { dir, options, first, text: await readFileText(dir, FILE) };
}

async function expectRuns(source: string, seen: string, main = MAIN): Promise<string> {
  const { dir, options, text } = await migrate(source, main);
  expect(linesWith(text, "from 'effect")).toStrictEqual([]);
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  expect(checked.stdout + checked.stderr).toBe('');
  const { stdout } = await execute(
    process.execPath,
    ['--conditions=@better-effect/source', 'src/main.ts'],
    { cwd: dir, timeout: 20_000 },
  );
  expect(stdout).toBe(`${EXPECTED_RESULTS}\n${seen}\n`);
  const again = await valueOfOp(runCodemod(options, realPorts));
  expect(again.changedFiles).toStrictEqual([]);
  expect(await readFileText(dir, FILE)).toBe(text);
  return text;
}

describe('codemod over request resolvers', () => {
  it(
    '[MRB-01] each key completes on its own and one key fails',
    async () => {
      const text = await expectRuns(perKey('load'), '["a","b","c"]');
      expect(linesWith(text, 'const UserResolver')).toStrictEqual([written('load')]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[MRB-02] a bulk load before the completion stays one load',
    async () => {
      await expectRuns(
        bulk((resolver) => resolver),
        '[["a","b","c"]]',
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[MRB-03] batchN of 2 loads two keys and then one',
    async () => {
      await expectRuns(
        bulk((resolver) => `RequestResolver.batchN(${resolver}, 2)`),
        '[["a","b"],["c"]]',
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[MRB-04] setDelay of 5 millis gives a window of 5',
    async () => {
      const source = perKey(
        'load',
        DURATION_EFFECT,
        `RequestResolver.setDelay(${loaderCalling('load')}, Duration.millis(5))`,
      );
      const text = await expectRuns(source, '["a","b","c"]');
      expect(linesWith(text, 'const UserResolver')).toStrictEqual([
        written('load', ', { window: 5 }'),
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[MRB-05] a union and another constructor are reported, each one once',
    async () => {
      const source = lines(
        EFFECT,
        'export const Mixed = RequestResolver.makeBatched((requests: ReadonlyArray<GetUser | GetPost>) => answer(requests));',
        'export const Single = RequestResolver.make(answer);',
      );
      const { first, text } = await migrate(source);
      expect(linesWith(text, 'export const')).toStrictEqual(linesWith(source, 'export const'));
      expect(idsAt(first, text, 'const Mixed')).toStrictEqual(['migrate-cache/fallbackResolver']);
      expect(idsAt(first, text, 'const Single')).toStrictEqual([
        'migrate-imports/fallbackMemberWithReplacement',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[MRB-06] batchN in a pipe is reported',
    async () => {
      const source = lines(
        EFFECT,
        'export const Piped = RequestResolver.makeBatched(answer).pipe(RequestResolver.batchN(2));',
      );
      const { first, text } = await migrate(source);
      expect(linesWith(text, 'batch(')).toStrictEqual([]);
      expect(
        idsAt(first, text, 'const Piped').filter((id) => id.startsWith('migrate-cache/')),
      ).toStrictEqual(['migrate-cache/fallbackResolver', 'migrate-cache/fallbackResolver']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[MRB-07] a request type that extends Request.Request stays and is reported',
    async () => {
      const declared = 'interface GetUser extends Request.Request<string> { readonly id: string }';
      const source = perKey('load').replace(PLAIN_TYPE, declared);
      const { first, text } = await migrate(source);
      expect(linesWith(text, 'const UserResolver')).toStrictEqual([written('load')]);
      expect(linesWith(text, 'interface GetUser')).toStrictEqual([declared]);
      expect(idsAt(first, text, 'interface GetUser')).toStrictEqual([
        'migrate-imports/fallbackMemberWithReplacement',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[MRB-08] each load gets the clock and the random source of the caller',
    async () => {
      const main = mainOf(
        ', {}, { clock: fakeClock({ now: 7 }), random: () => 0.5 }',
        "import { fakeClock } from '@better-effect/test';",
      );
      await expectRuns(perKey('loadWithContext'), '[["7","0.5"],["7","0.5"],["7","0.5"]]', main);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
