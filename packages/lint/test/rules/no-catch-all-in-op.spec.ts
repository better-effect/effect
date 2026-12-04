import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportWithSuggestions } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noCatchAllInOpRule } from '../../src/rules/no-catch-all-in-op.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const HEAD = [
  "import { NamedError, op } from '@better-effect/core';",
  "class Upstream extends NamedError('Upstream')<{ reason: string }> {}",
  'const fetchA = op()(async () => 1);',
];
const NARROW = (name: string): string =>
  `if (!(${name} instanceof Error && ${name}.name === 'Error')) throw ${name};`;
const withSuggestion = (line: number, column: number, output: string) => ({
  ...reportWithSuggestions('catchAllToFailure', [{ messageId: 'narrowByName', output }]),
  line,
  column,
});
const noSuggestion = (line: number, column: number) => ({
  ...reportWithSuggestions('catchAllToFailure', []),
  line,
  column,
});

/** `code` with `text` inserted as a new line before the 1-based `line`, at that line's indentation. */
const insertBefore = (code: string, line: number, text: string): string => {
  const rows = code.split('\n');
  const indent = /^ */.exec(rows[line - 1] ?? '')?.[0] ?? '';
  rows.splice(line - 1, 0, `${indent}${text}`);
  return rows.join('\n');
};

const trySuggested = lines(
  ...HEAD,
  'export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
  '  try {',
  '    return await use(fetchA);',
  '  } catch (e) {',
  `    ${NARROW('e')}`,
  '    return fail(new Upstream({ reason: String(e) }));',
  '  }',
  '});',
);

const validNarrowCode = lines(
  "import { NamedError, op } from '@better-effect/core';",
  "class Upstream extends NamedError('Upstream')<{ reason: string }> {}",
  'const fetchA = op()(async () => 1);',
  'export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
  '  try {',
  '    return await use(fetchA);',
  '  } catch (e) {',
  '    if (e instanceof RangeError) {',
  '      return fail(new Upstream({ reason: e.message }));',
  '    }',
  '    throw e;',
  '  }',
  '});',
  'export const loadAgain = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
  '  return use(fetchA).catch((e) => (e instanceof RangeError ? fail(new Upstream({ reason: e.message })) : Promise.reject(e)));',
  '});',
);

const validRethrowCode = lines(
  "import { NamedError, op } from '@better-effect/core';",
  "class Upstream extends NamedError('Upstream')<{}> {}",
  'const fetchA = op()(async () => 1);',
  'export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
  '  try {',
  '    await use(fetchA);',
  '  } catch (e) {',
  '    console.error(e);',
  '    throw e;',
  '  }',
  '  try {',
  '    await use(fetchA);',
  '  } catch (e) {',
  '    console.error(e);',
  '  }',
  '  try {',
  '    await use(fetchA);',
  '  } catch {',
  '    fail(new Upstream());',
  '  }',
  '  return 1;',
  '});',
);

const bothCatchCode = lines(
  "import { NamedError, op } from '@better-effect/core';",
  "class Upstream extends NamedError('Upstream')<{ reason: string }> {}",
  'const fetchA = op()(async () => 1);',
  'export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
  "  const a = await use(fetchA).catch(() => fail(new Upstream({ reason: 'a' })));",
  '  const b = await use(fetchA)',
  '    .then((n) => n + 1)',
  '    .catch((e) => {',
  '      console.error(e);',
  "      return fail(new Upstream({ reason: 'b' }));",
  '    });',
  '  return a + b;',
  '});',
);

const ctxCatchCode = lines(
  "import { NamedError, op } from '@better-effect/core';",
  "class Upstream extends NamedError('Upstream')<{}> {}",
  'const fetchA = op()(async () => 1);',
  'export const first = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
  '  try {',
  '    return await use(fetchA);',
  '  } catch {',
  '    return fail(new Upstream());',
  '  }',
  '});',
  'export const second = op<{ errors: Upstream }>()(async (ctx) => {',
  '  try {',
  '    return await ctx.use(fetchA);',
  '  } catch (e) {',
  '    void e;',
  '    return ctx.fail(new Upstream());',
  '  }',
  '});',
);

const valid: ValidCase[] = [
  // @rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10 @DV-03
  {
    name: '[no-catch-all-in-op] valid, a catch that narrows the error before `fail` and rethrows the rest',
    code: validNarrowCode,
  },
  // @rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10
  {
    name: "[no-catch-all-in-op] valid, a catch that rethrows, a catch that only logs, and a bare `fail(...)` statement are not this rule's business",
    code: validRethrowCode,
  },
  // @rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10
  {
    name: '[no-catch-all-in-op] valid, a catch outside every op body is not judged',
    code: lines(
      'declare function fail(error: Error): never;',
      'declare function work(): Promise<number>;',
      'export async function plain(): Promise<number> {',
      '  try {',
      '    return await work();',
      '  } catch (e) {',
      '    return fail(new Error(String(e)));',
      '  }',
      '}',
    ),
  },
  // @rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10
  {
    name: '[no-catch-all-in-op] valid, a nested helper function and an airlock callback inside an op body are not judged',
    code: lines(
      "import { NamedError, airlock, op } from '@better-effect/core';",
      "class Upstream extends NamedError('Upstream')<{}> {}",
      'declare function risky(): Promise<number>;',
      'const io = airlock({ classify: (e: unknown) => e });',
      'export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
      '  const helper = async (): Promise<number> => {',
      '    try {',
      '      return await risky();',
      '    } catch (e) {',
      '      return fail(new Upstream());',
      '    }',
      '  };',
      '  const wrapped = io(async () => {',
      '    try {',
      '      return await risky();',
      '    } catch (e) {',
      '      return fail(new Upstream());',
      '    }',
      '  });',
      '  return [helper, wrapped];',
      '});',
    ),
  },
  // @rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10
  {
    name: '[no-catch-all-in-op] valid, a function named `fail` that is not the op context `fail` is not judged',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function fail(message: string): never;',
      'declare function work(): Promise<number>;',
      'export const load = op()(async () => {',
      '  try {',
      '    return await work();',
      '  } catch (e) {',
      '    return fail(String(e));',
      '  }',
      '});',
    ),
  },
  // @rule:no-catch-all-in-op @T-1129 @H7 @fix:suggestion
  {
    name: '[no-catch-all-in-op] the result of the suggestion is silent',
    code: trySuggested,
  },
  // @rule:no-catch-all-in-op @T-1129 @H7 @fix:suggestion
  {
    name: "[no-catch-all-in-op] valid, a catch that narrows by `e.name`, by `e['name']`, or by the legacy `e._tag` is silent",
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class Upstream extends NamedError('Upstream')<{}> {}",
      'const fetchA = op()(async () => 1);',
      'export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
      '  try {',
      '    return await use(fetchA);',
      '  } catch (e) {',
      "    if (e instanceof Error && e.name === 'RangeError') return fail(new Upstream());",
      '    return 0;',
      '  }',
      '});',
      'export const loadComputed = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
      '  try {',
      '    return await use(fetchA);',
      '  } catch (e) {',
      "    return (e as Record<string, unknown>)['name'] === 'RangeError' ? fail(new Upstream()) : 0;",
      '  }',
      '});',
      'export const loadLegacy = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
      '  try {',
      '    return await use(fetchA);',
      '  } catch (e) {',
      "    if ((e as { _tag?: string })._tag === 'Upstream') return fail(new Upstream());",
      '    return 0;',
      '  }',
      '});',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10 @DV-03
  {
    name: '[no-catch-all-in-op] `try { await use(a) } catch (e) { return fail(...) }` in an op body is reported on the catch clause',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class Upstream extends NamedError('Upstream')<{ reason: string }> {}",
      'const fetchA = op()(async () => 1);',
      'export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
      '  try {',
      '    return await use(fetchA);',
      '  } catch (e) {',
      '    return fail(new Upstream({ reason: String(e) }));',
      '  }',
      '});',
    ),
    errors: [withSuggestion(7, 5, trySuggested)],
    output: null,
  },
  // @rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10 @DV-03
  {
    name: '[no-catch-all-in-op] a `.catch(...)` callback that returns `fail(...)` is reported on the `catch` name, in both callback forms',
    code: bothCatchCode,
    errors: [
      noSuggestion(5, 31),
      withSuggestion(8, 6, insertBefore(bothCatchCode, 9, NARROW('e'))),
    ],
    output: null,
  },
  // @rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10 @DV-03
  {
    name: '[no-catch-all-in-op] exceptional, a catch without a parameter and a context identifier `ctx.fail` are reported',
    code: ctxCatchCode,
    errors: [
      withSuggestion(
        7,
        5,
        insertBefore(ctxCatchCode.replace('catch {', 'catch (error) {'), 8, NARROW('error')),
      ),
      withSuggestion(14, 5, insertBefore(ctxCatchCode, 15, NARROW('e'))),
    ],
    output: null,
  },
  // @rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10
  {
    name: '[no-catch-all-in-op] same output in all hosts',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class Offline extends NamedError('Offline')<{}> {}",
      'declare function ping(): Promise<number>;',
      'export const check = op<{ errors: Offline }>()(async ({ fail }) => {',
      '  try {',
      '    return await ping();',
      '  } catch (error) {',
      '    return fail(new Offline());',
      '  }',
      '});',
    ),
    errors: [
      withSuggestion(
        7,
        5,
        lines(
          "import { NamedError, op } from '@better-effect/core';",
          "class Offline extends NamedError('Offline')<{}> {}",
          'declare function ping(): Promise<number>;',
          'export const check = op<{ errors: Offline }>()(async ({ fail }) => {',
          '  try {',
          '    return await ping();',
          '  } catch (error) {',
          `    ${NARROW('error')}`,
          '    return fail(new Offline());',
          '  }',
          '});',
        ),
      ),
    ],
    output: null,
  },
  // @rule:no-catch-all-in-op @T-1129 @H7 @fix:suggestion
  {
    name: '[no-catch-all-in-op] exceptional, a catch without a parameter gets one named `error` with the suggestion',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class Upstream extends NamedError('Upstream')<{}> {}",
      'const fetchA = op()(async () => 1);',
      'export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
      '  try {',
      '    return await use(fetchA);',
      '  } catch {',
      '    return fail(new Upstream());',
      '  }',
      '});',
    ),
    errors: [
      withSuggestion(
        7,
        5,
        lines(
          "import { NamedError, op } from '@better-effect/core';",
          "class Upstream extends NamedError('Upstream')<{}> {}",
          'const fetchA = op()(async () => 1);',
          'export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
          '  try {',
          '    return await use(fetchA);',
          '  } catch (error) {',
          `    ${NARROW('error')}`,
          '    return fail(new Upstream());',
          '  }',
          '});',
        ),
      ),
    ],
    output: null,
  },
  // @rule:no-catch-all-in-op @T-1129 @H7 @fix:suggestion
  {
    name: '[no-catch-all-in-op] a `.catch` callback with a block body gets the suggestion, an expression body does not',
    code: lines(
      "import { NamedError, op } from '@better-effect/core';",
      "class Upstream extends NamedError('Upstream')<{}> {}",
      'const fetchA = op()(async () => 1);',
      'export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
      '  const a = await use(fetchA).catch(() => fail(new Upstream()));',
      '  const b = await use(fetchA)',
      '    .catch((e) => {',
      '      return fail(new Upstream());',
      '    });',
      '  return a + b;',
      '});',
    ),
    errors: [
      noSuggestion(5, 31),
      withSuggestion(
        7,
        6,
        lines(
          "import { NamedError, op } from '@better-effect/core';",
          "class Upstream extends NamedError('Upstream')<{}> {}",
          'const fetchA = op()(async () => 1);',
          'export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
          '  const a = await use(fetchA).catch(() => fail(new Upstream()));',
          '  const b = await use(fetchA)',
          '    .catch((e) => {',
          `      ${NARROW('e')}`,
          '      return fail(new Upstream());',
          '    });',
          '  return a + b;',
          '});',
        ),
      ),
    ],
    output: null,
  },
  // @rule:no-catch-all-in-op @T-1129 @H7 @fix:suggestion
  {
    name: '[no-catch-all-in-op] legacy code that builds its failure with a `_tag` object is still reported, with the suggestion',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function work(): Promise<number>;',
      "export const load = op<{ errors: { _tag: 'Upstream' } }>()(async ({ fail }) => {",
      '  try {',
      '    return await work();',
      '  } catch (e) {',
      "    return fail({ _tag: 'Upstream' });",
      '  }',
      '});',
    ),
    errors: [
      withSuggestion(
        6,
        5,
        lines(
          "import { op } from '@better-effect/core';",
          'declare function work(): Promise<number>;',
          "export const load = op<{ errors: { _tag: 'Upstream' } }>()(async ({ fail }) => {",
          '  try {',
          '    return await work();',
          '  } catch (e) {',
          `    ${NARROW('e')}`,
          "    return fail({ _tag: 'Upstream' });",
          '  }',
          '});',
        ),
      ),
    ],
    output: null,
  },
  // @rule:no-catch-all-in-op @T-1129 @H7 @fix:suggestion
  {
    name: '[no-catch-all-in-op] exceptional, a spread of the caught value into the failure does not count as narrowing',
    code: lines(
      ...HEAD,
      'export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
      '  try {',
      '    return await use(fetchA);',
      '  } catch (e) {',
      '    return fail(new Upstream({ ...(e as { reason: string }) }));',
      '  }',
      '});',
    ),
    errors: [
      withSuggestion(
        7,
        5,
        lines(
          ...HEAD,
          'export const load = op<{ errors: Upstream }>()(async ({ use, fail }) => {',
          '  try {',
          '    return await use(fetchA);',
          '  } catch (e) {',
          `    ${NARROW('e')}`,
          '    return fail(new Upstream({ ...(e as { reason: string }) }));',
          '  }',
          '});',
        ),
      ),
    ],
    output: null,
  },
];

runRuleCases(
  'no-catch-all-in-op',
  noCatchAllInOpRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-catch-all-in-op options', () => {
  // @rule:no-catch-all-in-op @phase3 @catalogue:40 @fix:none @QG-10
  it('[no-catch-all-in-op] the rule takes no options: the empty list is accepted', () => {
    expect(acceptsOptions('no-catch-all-in-op', noCatchAllInOpRule, [])).toBe(true);
  });
  it('[no-catch-all-in-op] the rule takes no options: any option object is rejected', () => {
    expect(acceptsOptions('no-catch-all-in-op', noCatchAllInOpRule, [{}])).toBe(false);
    expect(acceptsOptions('no-catch-all-in-op', noCatchAllInOpRule, [{ unknown: true }])).toBe(
      false,
    );
  });
});
