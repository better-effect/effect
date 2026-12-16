import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { ValidCase } from '../harness.ts';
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

const valid: ValidCase[] = [
  {
    name: '[no-catch-all-in-op] valid, a catch that narrows the error before `fail` and rethrows the rest',
    code: validNarrowCode,
  },
  {
    name: "[no-catch-all-in-op] valid, a catch that rethrows, a catch that only logs, and a bare `fail(...)` statement are not this rule's business",
    code: validRethrowCode,
  },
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
  {
    name: '[no-catch-all-in-op] the result of the suggestion is silent',
    code: trySuggested,
  },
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

runRuleCases(
  'no-catch-all-in-op',
  noCatchAllInOpRule,
  { valid, invalid: [] },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-catch-all-in-op options', () => {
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
