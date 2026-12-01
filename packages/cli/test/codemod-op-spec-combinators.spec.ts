/*
Feature: codemod writes the exact op spec when the returned effect is a call of a generic core combinator (T-1340, T-1338 follow-up)
  Source: ai-plans/bdd/lint/migrate-query-generic-combinators.feature.md
  As the migration CLI
  I want `acquireUseRelease` whose use body returns `settle(x)`, `timeout(x, ms)`, `provide(x, deps)`, `all([...])`,
    `race([...])`, `any([...])` or `map(timeout(x, ms), f)` to get the errors and deps of that call
  So that the migrated file passes tsc against a consumer that pins every op to its exact errors and deps

  Background:
    Given a real project with the workspace packages linked, a source file with one site per combinator and a consumer
    file that compares each migrated op with its expected errors and deps in both directions

  @T-1340
  Scenario: every site is converted and the consumer type-checks (valid)
    When the codemod runs
    Then there is no error and tsc reports nothing

  @T-1340
  Scenario: a second run changes nothing (idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

  @T-1340
  Scenario: a combinator whose result spec the syntax cannot state is left unconverted (invalid)
    Given the use body is `recover(inner(d), handlers)` or `timeout(inner(d), 5, options)`
    When the codemod runs
    Then the text keeps `Effect.acquireUseRelease`

  @T-1340
  Scenario: a user function named `map` is an ordinary call (exceptional)
    Given the file declares its own `map` and the use body is `map(d + v)`
    When the codemod runs
    Then the site is converted and the consumer sees the errors of that function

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

const PRELUDE = [
  "import { Effect } from 'effect';",
  "import { all, any, map, provide, race, recover, settle, timeout } from '@better-effect/core';",
  "import type { Op } from '@better-effect/core';",
  '',
  'export class Boom {',
  "  readonly name = 'Boom';",
  '}',
  'export class Bang {',
  "  readonly name = 'Bang';",
  '}',
  'declare const inner: (f: string) => Op<string, Boom, {}>;',
  'declare const needs: (f: string) => Op<string, Boom, { a: number; b: string }>;',
  'declare const other: (f: string) => Op<number, Bang, { c: boolean }>;',
  "const open = Effect.sync(() => '/tmp/x');",
  '',
];

function site(name: string, use: string): string[] {
  return [
    `export const ${name} = (v: string) =>`,
    '  Effect.acquireUseRelease(',
    '    open,',
    `    (d) => ${use},`,
    '    (d) => Effect.sync(() => void d),',
    '  );',
    '',
  ];
}

const SITES: Readonly<Record<string, string>> = {
  settled: 'settle(inner(d + v))',
  timed: 'timeout(inner(d + v), 100)',
  provided: 'provide(needs(d + v), { a: 1 })',
  combined: 'all([inner(d + v), other(d + v)])',
  raced: 'race([needs(d + v), other(d + v)])',
  anyOf: 'any([inner(d + v), other(d + v)])',
  nested: 'map(timeout(inner(d + v), 5), (x) => x)',
};

const CHECK = [
  "import type { Deps, ErrorOf, TimeoutLimitError } from '@better-effect/core';",
  "import type { Bang, Boom } from './a.ts';",
  "import type { anyOf, combined, nested, provided, raced, settled, timed } from './a.ts';",
  '',
  'type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;',
  'type R<F extends (v: string) => unknown> = ReturnType<F>;',
  '',
  'export const settledErrors: Same<ErrorOf<R<typeof settled>>, never> = true;',
  'export const settledDeps: Same<Deps<R<typeof settled>>, {}> = true;',
  'export const timedErrors: Same<ErrorOf<R<typeof timed>>, Boom | TimeoutLimitError> = true;',
  'export const timedDeps: Same<Deps<R<typeof timed>>, {}> = true;',
  'export const providedErrors: Same<ErrorOf<R<typeof provided>>, Boom> = true;',
  'export const providedDeps: Same<Deps<R<typeof provided>>, { b: string }> = true;',
  'export const combinedErrors: Same<ErrorOf<R<typeof combined>>, Boom | Bang> = true;',
  'export const combinedDeps: Same<Deps<R<typeof combined>>, { c: boolean }> = true;',
  'export const racedErrors: Same<ErrorOf<R<typeof raced>>, Boom | Bang> = true;',
  'export const racedDeps: Same<Deps<R<typeof raced>>, { a: number; b: string; c: boolean }> = true;',
  'export const anyErrors: Same<ErrorOf<R<typeof anyOf>>, Boom | Bang> = true;',
  'export const nestedErrors: Same<ErrorOf<R<typeof nested>>, Boom | TimeoutLimitError> = true;',
  'export const nestedDeps: Same<Deps<R<typeof nested>>, {}> = true;',
  '',
];

const OWN_MAP = [
  "import { Effect } from 'effect';",
  "import type { Op } from '@better-effect/core';",
  '',
  'export class Boom {',
  "  readonly name = 'Boom';",
  '}',
  'const map = (f: string): Op<string, Boom, {}> => declared(f);',
  'declare const declared: (f: string) => Op<string, Boom, {}>;',
  "const open = Effect.sync(() => '/tmp/x');",
  '',
  ...site('own', 'map(d + v)'),
];

const OWN_CHECK = [
  "import type { ErrorOf } from '@better-effect/core';",
  "import type { Boom, own } from './a.ts';",
  '',
  'type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;',
  'export const ownErrors: Same<ErrorOf<ReturnType<typeof own>>, Boom> = true;',
  '',
];

interface Migrated {
  readonly first: string;
  readonly second: string;
  readonly errors: readonly unknown[];
  readonly tsc: string;
}

async function migrate(a: string[], check: string[]): Promise<Migrated> {
  const dir = await makeProject({
    'src/a.ts': a.join('\n'),
    'src/check.ts': check.join('\n'),
    'package.json': '{"type":"module"}',
  });
  await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: ['src/a.ts'], plugin };
  const one = await runCodemod(options, realPorts);
  const first = await readFileText(dir, 'src/a.ts');
  await runCodemod(options, realPorts);
  const second = await readFileText(dir, 'src/a.ts');
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  return { first, second, errors: one.errors, tsc: checked.stdout + checked.stderr };
}

const allSites = (): Promise<Migrated> =>
  migrate([...PRELUDE, ...Object.entries(SITES).flatMap(([name, use]) => site(name, use))], CHECK);

describe('codemod over acquireUseRelease returning a generic core combinator call', () => {
  it('[T-1340] every site is converted with its exact spec and the consumer type-checks', async () => {
    const { first, errors, tsc } = await allSites();
    expect(errors).toEqual([]);
    expect(tsc).toBe('');
    expect(first).not.toContain('Effect.acquireUseRelease');
    expect(first).not.toContain('typeof settle');
    expect(first).not.toContain('typeof timeout');
    expect(first).not.toContain('typeof provide');
  });

  it('[T-1340] a second run changes nothing', async () => {
    const { first, second } = await allSites();
    expect(second).toBe(first);
  });

  it('[T-1340] a combinator whose result spec the syntax cannot state keeps its text (invalid)', async () => {
    const { first, errors } = await migrate(
      [
        ...PRELUDE,
        ...site('recovered', "recover(inner(d + v), { Boom: () => 'x' })"),
        ...site('limited', 'timeout(inner(d + v), 5, { onTimeout: () => 1 })'),
      ],
      [],
    );
    expect(errors).toEqual([]);
    expect(first.split('Effect.acquireUseRelease').length - 1).toBe(2);
  });

  it('[T-1340] a user function named map is an ordinary call (exceptional)', async () => {
    const { first, errors, tsc } = await migrate(OWN_MAP, OWN_CHECK);
    expect(errors).toEqual([]);
    expect(first).not.toContain('Effect.acquireUseRelease');
    expect(first).toContain('ErrorOf<ReturnType<typeof map>>');
    expect(tsc).toBe('');
  });
});
