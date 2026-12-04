import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { noOrphanPromiseRule } from '../../src/rules/no-orphan-promise.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const valid: ValidCase[] = [
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] exceptional: without type information nothing is reported and nothing crashes',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function store(x: number): Promise<void>;',
      'export const main = op()(async () => {',
      '  void store(1);',
      '  store(2).catch(() => {});',
      '});',
    ),
  },
];

const typedValid: ValidCase[] = [
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] typed: awaited, returned, assigned, passed on, spawned and non-promise statements are fine',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function save(x: number): Promise<void>;',
      'declare function plain(x: number): number;',
      'declare function wrap(p: Promise<void>): unknown;',
      'declare const s: { spawn(job: unknown): { readonly done: Promise<unknown>; abort(): void } };',
      'declare const task: unknown;',
      'export const main = op()(async () => {',
      '  await save(1);',
      '  const p = save(2);',
      '  await p;',
      '  await Promise.all([save(3), save(4)]);',
      '  wrap(save(5));',
      '  s.spawn(task);',
      '  plain(6);',
      '  return save(7);',
      '});',
    ),
  },
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: "[no-orphan-promise] typed: a dropped `use(...)` call is `no-floating-op`'s construct, not this rule's",
    code: lines(
      "import { op } from '@better-effect/core';",
      'const sub = op()(async () => 1);',
      'export const main = op()(async ({ use }) => {',
      '  use(sub);',
      '});',
    ),
  },
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] typed: the same `void save(x)` outside an op body is left to the borrowed rule',
    code: lines(
      'declare function save(x: number): Promise<void>;',
      'export function plain(): void {',
      '  void save(1);',
      '  save(2).catch(() => {});',
      '}',
    ),
  },
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] typed: an airlock callback is promise land, not an op body',
    code: lines(
      "import { airlock } from '@better-effect/core';",
      'declare function classify(e: unknown): never;',
      'declare function save(x: number): Promise<void>;',
      'export const job = airlock({ classify })(async () => {',
      '  void save(1);',
      '  return 1;',
      '});',
    ),
  },
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] typed: `any` and `unknown` values are not thenable',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function opaque(): unknown;',
      'declare function loose(): ReturnType<typeof JSON.parse>;',
      'export const main = op()(async () => {',
      '  opaque();',
      '  loose();',
      '});',
    ),
  },
];

const typedInvalid: InvalidCase[] = [
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] typed: `void save(x)` in an op body is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function save(x: number): Promise<void>;',
      'export const main = op()(async () => {',
      '  void save(1);',
      '});',
    ),
    errors: [suggest(reportAt('orphanPromise', 4, 3), [])],
    output: null,
  },
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] typed: a statement `save(x).catch(() => {})` in an op body is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function save(x: number): Promise<void>;',
      'export const main = op()(async () => {',
      '  save(2).catch(() => {});',
      '});',
    ),
    errors: [suggest(reportAt('orphanPromise', 4, 3), [])],
    output: null,
  },
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] typed: a bare call, a `.then` chain and a `.finally` chain are reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function save(x: number): Promise<void>;',
      'export const main = op()(async () => {',
      '  save(3);',
      '  save(4).then(() => undefined);',
      '  save(5).finally(() => undefined);',
      '});',
    ),
    errors: [
      suggest(reportAt('orphanPromise', 4, 3), []),
      suggest(reportAt('orphanPromise', 5, 3), []),
      suggest(reportAt('orphanPromise', 6, 3), []),
    ],
    output: null,
  },
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] typed: a `PromiseLike` result and a union that contains a promise are thenable',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function later(): PromiseLike<number>;',
      'declare function maybe(): Promise<void> | undefined;',
      'export const main = op()(async () => {',
      '  later();',
      '  maybe();',
      '});',
    ),
    errors: [
      suggest(reportAt('orphanPromise', 5, 3), []),
      suggest(reportAt('orphanPromise', 6, 3), []),
    ],
    output: null,
  },
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] typed: an orphan started in a nested callback of an op body is reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function save(x: number): Promise<void>;',
      'declare const items: readonly number[];',
      'export const main = op()(async () => {',
      '  items.forEach((item) => {',
      '    void save(item);',
      '  });',
      '});',
    ),
    errors: [suggest(reportAt('orphanPromise', 6, 5), [])],
    output: null,
  },
  // @rule:no-orphan-promise @phase3 @catalogue:33 @fix:none @typed @QG-10 @DV-06
  {
    name: '[no-orphan-promise] same diagnostics in every host that has type information',
    code: lines(
      "import { op } from '@better-effect/core';",
      'declare function persist(x: number): Promise<void>;',
      'export const main = op()(async () => {',
      '  void persist(7);',
      '});',
    ),
    errors: [suggest(reportAt('orphanPromise', 4, 3), [])],
    output: null,
  },
];

// Without type information (oxlint, ESLint without a program) every typed source stays silent.
const silent: ValidCase[] = [
  ...valid,
  ...typedValid,
  ...typedInvalid.map((entry): ValidCase => ({
    name: `${entry.name ?? entry.code} (no type information)`,
    code: entry.code,
  })),
];

runRuleCases(
  'no-orphan-promise',
  noOrphanPromiseRule,
  { valid: silent, invalid: [] },
  { hosts: ['eslint', 'oxlint'] },
);
runRuleCases(
  'no-orphan-promise (typed)',
  noOrphanPromiseRule,
  { valid: typedValid, invalid: typedInvalid },
  { hosts: ['eslint'], typed: true },
);
