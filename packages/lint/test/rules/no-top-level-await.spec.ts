import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noTopLevelAwaitRule } from '../../src/rules/no-top-level-await.ts';

// Every case is one Scenario of the feature above; the sources carry their own imports, so the positions are the
// feature's positions. Each expected report names the text it covers: `invalid1` checks that text at the
// position when the file loads, so a wrong column fails before any host runs.
const NAME = 'no-top-level-await';
const lines = (...rows: string[]): string => rows.join('\n');

/** One expected report; `covering` is the text the feature says the report starts at. */
interface Hit {
  readonly report: ExpectedReport;
  readonly covering: string;
}

interface HitSuggestion {
  readonly messageId: string;
  readonly output: string;
  readonly data?: Record<string, unknown>;
}

function at(
  messageId: string,
  line: number,
  column: number,
  covering: string,
  data?: Record<string, unknown>,
  suggestion?: HitSuggestion,
): Hit {
  return {
    covering,
    report: {
      messageId,
      line,
      column,
      ...(data === undefined ? {} : { data }),
      ...(suggestion === undefined ? {} : { suggestions: [suggestion] }),
    },
  };
}

function invalid1(
  title: string,
  code: string,
  hits: readonly Hit[],
  output: string | null,
  extra: { options?: unknown[]; filename?: string } = {},
): InvalidCase {
  const rows = code.split('\n');
  for (const hit of hits) {
    const { line, column } = hit.report;
    const row = rows[(line ?? 1) - 1] ?? '';
    if (!row.startsWith(hit.covering, (column ?? 1) - 1))
      throw new Error(
        `bad position ${String(line)}:${String(column)} "${hit.covering}" in ${title}`,
      );
  }
  return {
    name: `[${NAME}] ${title}`,
    code,
    errors: hits.map((hit) => hit.report),
    output,
    ...(extra.options === undefined ? {} : { options: extra.options }),
    ...(extra.filename === undefined ? {} : { filename: extra.filename }),
  };
}

const valid: ValidCase[] = [
  {
    name: '[no-top-level-await] valid, `await` inside functions of every kind',
    code: lines(
      'declare function load(): Promise<number>;',
      'declare const src: AsyncIterable<number>;',
      'export async function a(): Promise<number> {',
      '  return await load();',
      '}',
      'export const b = async (): Promise<number> => await load();',
      'export const c = async function (): Promise<number> {',
      '  return await load();',
      '};',
      'export class Loader {',
      '  async run(): Promise<number> {',
      '    return await load();',
      '  }',
      '  static async make(): Promise<number> {',
      '    for await (const x of src) {',
      '      return x;',
      '    }',
      '    return 0;',
      '  }',
      '  get later(): Promise<number> {',
      '    return (async () => await load())();',
      '  }',
      '}',
      'export const o = {',
      '  async method(): Promise<number> {',
      '    await using handle = await open();',
      '    return handle ? 1 : 0;',
      '  },',
      '};',
      'declare function open(): Promise<AsyncDisposable>;',
    ),
  },
  {
    name: '[no-top-level-await] valid, a promise chain, a dynamic import and a plain `using` at top level',
    code: lines(
      'declare function load(): Promise<number>;',
      'declare function acquire(): Disposable;',
      'export const pending = load().then((n) => n + 1);',
      "export const lazy = import('./other.ts');",
      'using handle = acquire();',
      'export const held = handle;',
    ),
  },
  {
    name: '[no-top-level-await] exceptional, a module without any await and an empty module',
    code: lines('export {};'),
  },
];

const invalid: InvalidCase[] = [
  invalid1(
    'a bare `await` statement at top level is reported',
    lines('declare function init(): Promise<void>;', 'await init();', 'export const ready = true;'),
    [at('topLevelAwait', 2, 1, 'await init()', undefined)],
    null,
    {},
  ),
  invalid1(
    'an exported value built with `await` is reported',
    lines('declare function load(): Promise<number>;', 'export const value = await load();'),
    [at('topLevelAwait', 2, 22, 'await load()', undefined)],
    null,
    {},
  ),
  invalid1(
    '`export default await ...` is reported',
    lines('declare function build(): Promise<object>;', 'export default await build();'),
    [at('topLevelAwait', 2, 16, 'await build()', undefined)],
    null,
    {},
  ),
  invalid1(
    '`for await` at top level is reported on the statement',
    lines(
      'declare const src: AsyncIterable<number>;',
      'for await (const x of src) {}',
      'export const done = true;',
    ),
    [at('topLevelAwait', 2, 1, 'for await (const x of src) {}', undefined)],
    null,
    {},
  ),
  invalid1(
    'an `await using` declaration at top level is reported',
    lines(
      'declare function open(): Promise<AsyncDisposable>;',
      'await using handle = await open();',
      'export const used = handle;',
    ),
    [
      at('topLevelAwait', 2, 1, 'await using handle', undefined),
      at('topLevelAwait', 2, 22, 'await open()', undefined),
    ],
    null,
    {},
  ),
  invalid1(
    'an `await` inside a top-level block, `if` or `try` is still top level',
    lines(
      'declare function a(): Promise<void>;',
      'declare function b(): Promise<void>;',
      'if (Math.random() > 1) {',
      '  await a();',
      '}',
      'try {',
      '  await b();',
      '} catch {',
      '  // ignored on purpose',
      '}',
      'export const flag = true;',
    ),
    [
      at('topLevelAwait', 4, 3, 'await a()', undefined),
      at('topLevelAwait', 7, 3, 'await b()', undefined),
    ],
    null,
    {},
  ),
  invalid1(
    'nested awaits are reported one by one',
    lines(
      'declare function outer(value: number): Promise<number>;',
      'declare function inner(): Promise<number>;',
      'export const nested = await outer(await inner());',
    ),
    [
      at('topLevelAwait', 3, 23, 'await outer(', undefined),
      at('topLevelAwait', 3, 35, 'await inner()', undefined),
    ],
    null,
    {},
  ),
  invalid1(
    'same diagnostics in every host',
    lines("export const response = await fetch('https://example.test/config');"),
    [at('topLevelAwait', 1, 25, 'await fetch(', undefined)],
    null,
    {},
  ),
];

runRuleCases(NAME, noTopLevelAwaitRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-top-level-await options', () => {
  it('[no-top-level-await] the rule has no options: none is accepted, any object is rejected', () => {
    expect(acceptsOptions(NAME, noTopLevelAwaitRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noTopLevelAwaitRule, [{ unknown: true }])).toBe(false);
  });
});
