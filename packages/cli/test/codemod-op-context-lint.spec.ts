/*
Feature: the codemod output passes the project's own no-shadow and no-unused-vars (T-1391, router upgrade run 6)
  As the migration CLI
  I want the bindings the rewrites emit (op context members, layer type parameters, release parameters) to hide nothing and to be read
  So that a project whose lint config has `no-shadow` and `no-unused-vars` stays lint-clean after the upgrade

  Background:
    Given a real project with the router shapes: a nested `Effect.gen` inside an `Effect.fn` that both read the clock, a `Layer.effect` factory whose cache read is the only `yield*` left besides services, a function over a `Layer.Layer<R, E>` parameter, and an `acquireUseRelease` whose use and release both name the value `dir`
    And the real lint plugin with every migrate rule

  @T-1391 @router:src/delivery.ts:146 @router:src/secrets.ts:23 @router:src/handler.ts:181 @router:src/cli/aws-secrets.ts:87
  Scenario: the migrated files have no no-shadow and no unused binding outside the imports
    When the codemod runs to a fixed point
    And typescript-eslint `no-shadow` and `no-unused-vars` lint the written files
    Then no `no-shadow` finding is left
    And no `no-unused-vars` finding is left outside an import declaration
    And the nested op reads its own context through fresh names (`use2(`)

  @T-1391
  Scenario: a second run changes nothing (idempotent)
    Given the files the first run wrote
    When the codemod runs again
    Then every file text is the same

  @T-1391
  Scenario: the same lint over the unmigrated files is clean, so every finding would be the rewrite's (exceptional)
    Given the original Effect files
    When the same lint runs over them
    Then no `no-shadow` finding and no `no-unused-vars` finding outside an import is reported

Unit tests are generated from this BDD description.
*/
import { afterAll, describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const lines = (...rows: string[]): string => rows.join('\n');

const STORE = lines(
  "import { Context, Data, Effect } from 'effect';",
  '',
  "export class ReadFailed extends Data.TaggedError('ReadFailed')<{ readonly id: string }> {}",
  '',
  'export class Store extends Context.Service<',
  '  Store,',
  '  { readonly read: (id: string) => Effect.Effect<string, ReadFailed> }',
  ">()('x/Store') {}",
  '',
);

const DELIVERY = lines(
  "import { Clock, Context, Data, Effect } from 'effect';",
  '',
  'export class Delivery extends Context.Service<',
  '  Delivery,',
  '  { readonly send: (path: string) => Effect.Effect<number> }',
  ">()('x/Delivery') {}",
  '',
  "class Retryable extends Data.TaggedError('Retryable')<{ readonly status: number }> {}",
  '',
  "export const deliver = Effect.fn('deliver')(function* (path: string, deadlineMs: number) {",
  '  const delivery = yield* Delivery;',
  '  const startedAt = yield* Clock.currentTimeMillis;',
  '  const attempt = Effect.gen(function* () {',
  '    const remaining = deadlineMs - (yield* Clock.currentTimeMillis);',
  '    const status = yield* delivery.send(path);',
  '    if (status >= 500 && remaining > 0) return yield* new Retryable({ status });',
  '    return status;',
  '  });',
  '  const status = yield* attempt;',
  '  return { status, ms: (yield* Clock.currentTimeMillis) - startedAt };',
  '});',
  '',
);

const SECRET = lines(
  "import { Cache, Context, Data, Duration, Effect, Exit, Layer } from 'effect';",
  "import { Store } from './store.ts';",
  '',
  "export class Unseeded extends Data.TaggedError('Unseeded')<{}> {}",
  '',
  'export class Secret extends Context.Service<',
  '  Secret,',
  '  { readonly get: Effect.Effect<string, Unseeded> }',
  ">()('x/Secret') {",
  '  static readonly layer = Layer.effect(',
  '    this,',
  '    Effect.gen(function* () {',
  '      const store = yield* Store;',
  '      const cache = yield* Cache.makeWith((id: string) => store.read(id), {',
  '        capacity: 1,',
  '        timeToLive: (exit) => (Exit.isSuccess(exit) ? Duration.millis(1000) : Duration.zero),',
  '      });',
  '      return {',
  "        get: Cache.get(cache, 'signing').pipe(",
  "          Effect.filterOrFail((secret) => secret !== '', () => new Unseeded()),",
  '        ),',
  '      };',
  '    }),',
  '  );',
  '}',
  '',
);

const HANDLER = lines(
  "import { Layer, ManagedRuntime } from 'effect';",
  "import type { Secret } from './secret.ts';",
  '',
  'export function makeRuntime<E>(layer: Layer.Layer<Secret, E>) {',
  '  return ManagedRuntime.make(layer);',
  '}',
  '',
);

const TEMP = lines(
  "import { Effect } from 'effect';",
  '',
  'declare function makeTemp(): string;',
  'declare function removeDir(dir: string): void;',
  '',
  'export const withTemp = (write: (dir: string) => Effect.Effect<number>) =>',
  '  Effect.acquireUseRelease(',
  '    Effect.sync(() => makeTemp()),',
  '    (dir) => write(dir),',
  '    (dir) => Effect.sync(() => removeDir(dir)),',
  '  );',
  '',
);

const FILES: Readonly<Record<string, string>> = {
  'src/store.ts': STORE,
  'src/delivery.ts': DELIVERY,
  'src/secret.ts': SECRET,
  'src/handler.ts': HANDLER,
  'src/temp.ts': TEMP,
};
const PATHS = Object.keys(FILES);

function isPlugin(value: unknown): value is ESLint.Plugin {
  return typeof value === 'object' && value !== null && 'rules' in value;
}

/** The typescript-eslint plugin, whose `no-shadow` and `no-unused-vars` understand type positions. */
const TS_PLUGIN: ESLint.Plugin = isPlugin(tseslint.plugin) ? tseslint.plugin : {};

/** `<file>:<line> <rule>: <message>` of every no-shadow finding and every no-unused-vars finding outside an import. */
function bindingFindings(path: string, text: string): readonly string[] {
  const config: Linter.Config[] = [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { ts: TS_PLUGIN },
      rules: { 'ts/no-shadow': 'error', 'ts/no-unused-vars': 'error' },
    },
  ];
  const source = text.split('\n');
  return new Linter({ configType: 'flat' })
    .verify(text, config, path)
    .filter(
      (message) =>
        message.ruleId === 'ts/no-shadow' ||
        (message.ruleId === 'ts/no-unused-vars' &&
          !(source[message.line - 1] ?? '').trimStart().startsWith('import')),
    )
    .map(
      (message) => `${path}:${String(message.line)} ${String(message.ruleId)}: ${message.message}`,
    );
}

async function migrate(): Promise<{
  readonly first: Readonly<Record<string, string>>;
  readonly second: Readonly<Record<string, string>>;
}> {
  const dir = await makeProject(FILES);
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: PATHS, plugin };
  const read = async (): Promise<Record<string, string>> => {
    const texts: Record<string, string> = {};
    for (const path of PATHS) texts[path] = await readFileText(dir, path);
    return texts;
  };
  expect((await runCodemod(options, realPorts)).errors).toEqual([]);
  const first = await read();
  expect((await runCodemod(options, realPorts)).errors).toEqual([]);
  return { first, second: await read() };
}

describe('codemod output against no-shadow and no-unused-vars', () => {
  it('[T-1391] the migrated files have no no-shadow and no unused binding outside the imports', async () => {
    const { first } = await migrate();
    expect(PATHS.flatMap((path) => bindingFindings(path, first[path] ?? ''))).toEqual([]);
    expect(first['src/delivery.ts']).toContain('use2(');
    expect(first['src/delivery.ts']).not.toContain('Effect.gen');
  });

  it('[T-1391] a second run changes nothing', async () => {
    const { first, second } = await migrate();
    expect(second).toEqual(first);
  });

  it('[T-1391] the unmigrated files are clean under the same lint (exceptional)', () => {
    expect(PATHS.flatMap((path) => bindingFindings(path, FILES[path] ?? ''))).toEqual([]);
  });
});
