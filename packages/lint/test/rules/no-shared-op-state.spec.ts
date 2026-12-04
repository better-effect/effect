import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noSharedOpStateRule } from '../../src/rules/no-shared-op-state.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] valid, locals of the body, writes through the parameters and reads of outer constants are accepted',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const LIMIT = 10;',
      'const names = new Map<string, number>();',
      'export const work = op()(async ({ deps }) => {',
      '  let local = 0;',
      '  const seen = new Set<number>();',
      '  local += LIMIT;',
      '  seen.add(local);',
      "  deps.store.set('k', local);",
      '  deps.counter.value++;',
      "  return names.get('a') ?? local;",
      '});',
    ),
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] exceptional, a body-local variable that shadows an outer name is not reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'let hits = 0;',
      'const cache = new Map<string, number>();',
      'export const shadow = op()(async () => {',
      '  let hits = 0;',
      '  hits++;',
      '  const cache = new Map<string, number>();',
      "  cache.set('a', hits);",
      '  return hits;',
      '});',
      'export const keep = hits + cache.size;',
    ),
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] valid, writes outside any op body and in functions that are not op bodies are accepted',
    code: lines(
      'let counter = 0;',
      'const registry = new Map<string, number>();',
      'export function bump(): number {',
      '  counter++;',
      "  registry.set('a', counter);",
      '  return counter;',
      '}',
    ),
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] valid, a mutating-looking method on a binding whose initialiser is not a collection is not judged',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { store } from './store';",
      'const local = store.open();',
      'export const noJudgement = op()(async () => {',
      "  local.set('a', 1);",
      "  store.set('b', 2);",
      '});',
    ),
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28 @T-1318
  {
    name: '[no-shared-op-state] valid, a test fake in test/fixtures.ts may record into captured state',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const calls: string[] = [];',
      'let count = 0;',
      'export const send = (id: string) =>',
      '  op()(async () => {',
      '    calls.push(id);',
      '    count++;',
      '  });',
    ),
    filename: 'test/fixtures.ts',
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28 @T-1318
  {
    name: '[no-shared-op-state] valid, a test fake in src/router.test.ts may record into captured state',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const calls: string[] = [];',
      'let count = 0;',
      'export const send = (id: string) =>',
      '  op()(async () => {',
      '    calls.push(id);',
      '    count++;',
      '  });',
    ),
    filename: 'src/router.test.ts',
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28 @T-1318
  {
    name: '[no-shared-op-state] valid, a test fake in src/__tests__/fake.ts may record into captured state',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const calls: string[] = [];',
      'let count = 0;',
      'export const send = (id: string) =>',
      '  op()(async () => {',
      '    calls.push(id);',
      '    count++;',
      '  });',
    ),
    filename: 'src/__tests__/fake.ts',
  },
];

const invalid: InvalidCase[] = [
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28 @T-1318
  {
    name: '[no-shared-op-state] exceptional, src/latest.ts only resembles a test path and is still judged',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const calls: string[] = [];',
      'let count = 0;',
      'export const send = (id: string) =>',
      '  op()(async () => {',
      '    calls.push(id);',
      '    count++;',
      '  });',
    ),
    filename: 'src/latest.ts',
    errors: [reportAt('sharedOpState', 6, 5), reportAt('sharedOpState', 7, 5)],
    output: null,
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28 @T-1318
  {
    name: '[no-shared-op-state] exceptional, src/testing/fake.ts only resembles a test path and is still judged',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const calls: string[] = [];',
      'let count = 0;',
      'export const send = (id: string) =>',
      '  op()(async () => {',
      '    calls.push(id);',
      '    count++;',
      '  });',
    ),
    filename: 'src/testing/fake.ts',
    errors: [reportAt('sharedOpState', 6, 5), reportAt('sharedOpState', 7, 5)],
    output: null,
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] an update of a module-level counter in an op body is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'let hits = 0;',
      'export const count = op()(async () => {',
      '  hits++;',
      '  return hits;',
      '});',
    ),
    errors: [reportAt('sharedOpState', 4, 3)],
    output: null,
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] assignments to a module-level variable are reported, compound operators included',
    code: lines(
      "import { op } from '@better-effect/core';",
      'let total = 0;',
      'export const add = op()(async () => {',
      '  total += 2;',
      '  total = 0;',
      '});',
    ),
    errors: [reportAt('sharedOpState', 4, 3), reportAt('sharedOpState', 5, 3)],
    output: null,
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] a mutating method on a module-level Map is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const cache = new Map<string, number>();',
      'const seen = new Set<string>();',
      'export const remember = op()(async () => {',
      '  cache.set(key, 1);',
      '  seen.add(key);',
      '});',
      'declare const key: string;',
    ),
    errors: [reportAt('sharedOpState', 5, 3), reportAt('sharedOpState', 6, 3)],
    output: null,
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] a push on a module-level array literal is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const log: number[] = [];',
      'export const record = op()(async () => {',
      '  log.push(1);',
      '});',
    ),
    errors: [reportAt('sharedOpState', 4, 3)],
    output: null,
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] member writes on an outer object are reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const state = { count: 0, items: [1] };',
      'const table: Record<string, number> = {};',
      'export const write = op()(async () => {',
      '  state.count = 1;',
      '  table[key] = 2;',
      '  state.items.length++;',
      '});',
      'declare const key: string;',
    ),
    errors: [
      reportAt('sharedOpState', 5, 3),
      reportAt('sharedOpState', 6, 3),
      reportAt('sharedOpState', 7, 3),
    ],
    output: null,
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] a let of the enclosing function captured and assigned by the op body is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export function makeOp(value: number) {',
      '  let last = 0;',
      '  return op()(async () => {',
      '    last = value;',
      '    return last;',
      '  });',
      '}',
    ),
    errors: [reportAt('sharedOpState', 5, 5)],
    output: null,
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] a write inside a callback nested in the op body is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'let sum = 0;',
      'export const total = op()(async () => {',
      '  [1, 2, 3].forEach((n) => { sum += n; });',
      '  return 0;',
      '});',
    ),
    errors: [reportAt('sharedOpState', 4, 30)],
    output: null,
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] option mutatingMethods replaces the default list',
    code: lines(
      "import { op } from '@better-effect/core';",
      'const seen = new Set<string>();',
      'const audit = new Set<string>();',
      'export const trail = op()(async () => {',
      "  audit.record('x');",
      "  seen.add('x');",
      '});',
    ),
    options: [{ mutatingMethods: ['record'] }],
    errors: [reportAt('sharedOpState', 5, 3)],
    output: null,
  },
  // @rule:no-shared-op-state @phase3 @catalogue:41 @fix:none @QG-10 @DV-28
  {
    name: '[no-shared-op-state] same output in all hosts',
    code: lines(
      "import { op } from '@better-effect/core';",
      'let calls = 5;',
      'export const spend = op()(async () => {',
      '  calls--;',
      '  return calls;',
      '});',
    ),
    errors: [reportAt('sharedOpState', 4, 3)],
    output: null,
  },
];

runRuleCases(
  'no-shared-op-state',
  noSharedOpStateRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-shared-op-state options', () => {
  it('[no-shared-op-state] accepts no option and a list of method names', () => {
    expect(acceptsOptions('no-shared-op-state', noSharedOpStateRule, [])).toBe(true);
    expect(
      acceptsOptions('no-shared-op-state', noSharedOpStateRule, [{ mutatingMethods: ['set'] }]),
    ).toBe(true);
  });
  it('[no-shared-op-state] rejects a string, an empty entry and an unknown property', () => {
    expect(
      acceptsOptions('no-shared-op-state', noSharedOpStateRule, [{ mutatingMethods: 'set' }]),
    ).toBe(false);
    expect(
      acceptsOptions('no-shared-op-state', noSharedOpStateRule, [{ mutatingMethods: [''] }]),
    ).toBe(false);
    expect(acceptsOptions('no-shared-op-state', noSharedOpStateRule, [{ other: true }])).toBe(
      false,
    );
  });
});
