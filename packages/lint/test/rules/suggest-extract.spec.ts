import { join } from 'node:path';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { hiddenSpanCases } from '../support/hidden-span.ts';
import { createSuggestExtractRule } from '../../src/rules/suggest-extract.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const spanCopies = (...calls: string[]): string =>
  lines(
    "import { op } from '@better-effect/core';",
    "import { withSpan } from '@better-effect/opentelemetry';",
    "import { retry } from '@better-effect/schedule';",
    "const a = op('loadA')(async () => 1);",
    ...calls.map((call, index) => `export const copy${String(index)} = ${call};`),
  );

const CASE_DIR = join(import.meta.dirname, 'suggest-extract-cases');
const CASE_FILE = join(CASE_DIR, 'case.ts');
const POLICY_CASE_FILE = join(CASE_DIR, 'policies.ts');

const fileOf = (entry: { readonly filename?: string }): string => {
  if (entry.filename === undefined) return CASE_FILE;
  return entry.filename === 'src/policies.ts' ? POLICY_CASE_FILE : entry.filename;
};

const isolated = <T extends { readonly filename?: string }>(entries: readonly T[]): T[] =>
  entries.map((entry) => ({ ...entry, filename: fileOf(entry) }));

const valid: ValidCase[] = [
  {
    name: '[suggest-extract] valid, two copies are below the default threshold',
    code: lines(
      "import { op, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      'const a = op()(async () => 1);',
      'export const one = retry(timeout(a, 7_000), { times: 2 });',
      'export const two = retry(timeout(a, 7_000), { times: 2 });',
    ),
  },
  {
    name: '[suggest-extract] valid, three combinations that differ in a literal are different combinations',
    code: lines(
      "import { op, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      'const a = op()(async () => 1);',
      'export const one = retry(timeout(a, 1_000), { times: 2 });',
      'export const two = retry(timeout(a, 1_000), { times: 3 });',
      'export const three = retry(timeout(a, 2_000), { times: 2 });',
    ),
  },
  {
    name: '[suggest-extract] valid, chains that are not policy-like are never counted',
    code: lines(
      "import { op, map, shield } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      'const a = op()(async () => 1);',
      'const policy = { times: 3 };',
      'export const p1 = shield(a);',
      'export const p2 = shield(a);',
      'export const p3 = shield(a);',
      'export const m1 = map(a, (x) => x + 1);',
      'export const m2 = map(a, (x) => x + 1);',
      'export const m3 = map(a, (x) => x + 1);',
      'export const r1 = retry(a, policy);',
      'export const r2 = retry(a, policy);',
      'export const r3 = retry(a, policy);',
    ),
  },
  {
    name: '[suggest-extract] valid, different callees, relative imports, node: builtins and better-effect calls are not counted',
    code: lines(
      "import fs from 'node:fs';",
      "import { clients } from './clients';",
      "import { run } from '@better-effect/core';",
      "import stripe from 'stripe-client';",
      'declare const deps: object;',
      'export function many() {',
      "  fs.readFileSync('a');",
      "  fs.readFileSync('b');",
      "  fs.readFileSync('c');",
      "  clients.http.get('a');",
      "  clients.http.get('b');",
      "  clients.http.get('c');",
      '  stripe.charges.create({});',
      '  stripe.charges.refund({});',
      '  stripe.customers.create({});',
      '  return run.name + String(deps);',
      '}',
    ),
  },
  {
    name: '[suggest-extract] valid, the same raw calls inside an airlock file are not judged',
    code: lines(
      "import stripe from 'stripe-client';",
      'export function charges() {',
      '  stripe.charges.create({});',
      '  stripe.charges.create({});',
      '  stripe.charges.create({});',
      '  stripe.charges.create({});',
      '}',
    ),
    filename: 'src/airlocks/stripe.ts',
  },
  {
    name: '[suggest-extract] valid, repeats inside the policies module are exempt and not counted',
    code: lines(
      "import { op, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      'const a = op()(async () => 1);',
      'export const p1 = retry(timeout(a, 4_000), { times: 2 });',
      'export const p2 = retry(timeout(a, 4_000), { times: 2 });',
      'export const p3 = retry(timeout(a, 4_000), { times: 2 });',
      'export const p4 = retry(timeout(a, 4_000), { times: 2 });',
    ),
    filename: 'src/policies.ts',
  },
  {
    name: '[suggest-extract] option policyFiles names another exempt module',
    code: lines(
      "import { op, timeout } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'export const one = timeout(a, 6_000);',
      'export const two = timeout(a, 6_000);',
      'export const three = timeout(a, 6_000);',
    ),
    filename: 'src/presets/net.ts',
    options: [{ policyFiles: ['presets'] }],
  },
  {
    name: '[suggest-extract] valid, three ts.isIdentifier calls are not a repeated raw call',
    code: lines(
      "import ts from 'typescript';",
      'declare const node: ts.Node;',
      'export const a = ts.isIdentifier(node);',
      'export const b = ts.isIdentifier(node);',
      'export const c = ts.isIdentifier(node);',
    ),
  },
  {
    name: '[suggest-extract] valid, a member listed in pureMembers is not counted',
    code: lines(
      "import ts from 'typescript';",
      'declare const node: ts.Node;',
      'export const a = ts.forEachChild(node, () => 1);',
      'export const b = ts.forEachChild(node, () => 2);',
      'export const c = ts.forEachChild(node, () => 3);',
    ),
  },
  {
    name: '[suggest-extract] valid, the default pureMembers cover getNameOfDeclaration and getCombinedModifierFlags',
    code: lines(
      "import ts from 'typescript';",
      'declare const declaration: ts.Declaration;',
      'export const a = ts.getNameOfDeclaration(declaration);',
      'export const b = ts.getNameOfDeclaration(declaration);',
      'export const c = ts.getNameOfDeclaration(declaration);',
      'export const d = ts.getCombinedModifierFlags(declaration);',
      'export const e = ts.getCombinedModifierFlags(declaration);',
      'export const f = ts.getCombinedModifierFlags(declaration);',
    ),
  },
  {
    name: '[suggest-extract] option pureMembers names another member that is not counted',
    code: lines(
      "import ts from 'typescript';",
      "export const a = ts.createSourceFile('a.ts', '', ts.ScriptTarget.Latest);",
      "export const b = ts.createSourceFile('b.ts', '', ts.ScriptTarget.Latest);",
      "export const c = ts.createSourceFile('c.ts', '', ts.ScriptTarget.Latest);",
    ),
    filename: 'src/pure-members.ts',
    options: [{ pureMembers: ['createSourceFile'] }],
  },
  {
    name: '[suggest-extract] valid, rstest calls repeated in a test file are not counted',
    code: lines(
      "import { rs, it } from '@rstest/core';",
      'export const a = rs.spyOn(globalThis, "setTimeout");',
      'export const b = rs.spyOn(globalThis, "setInterval");',
      'export const c = rs.spyOn(globalThis, "clearTimeout");',
      'export const d = rs.restoreAllMocks();',
      'export const e = rs.restoreAllMocks();',
      'export const f = rs.restoreAllMocks();',
      'it.each([1])("x", () => undefined);',
      'it.each([2])("y", () => undefined);',
      'it.each([3])("z", () => undefined);',
    ),
    filename: 'src/rstest-calls.spec.ts',
  },
  {
    name: '[SPW-08] valid, three retries of spans with different names are different combinations',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { withSpan } from '@better-effect/opentelemetry';",
      "import { retry } from '@better-effect/schedule';",
      "const a = op('loadA')(async () => 1);",
      "export const one = retry(withSpan('load.one', a), { times: 2 });",
      "export const two = retry(withSpan('load.two', a), { times: 2 });",
      "export const three = retry(withSpan('load.three', a), { times: 2 });",
    ),
  },
  {
    name: '[SPW-09] valid, three copies of traced from @better-effect/otel are not a span helper',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { traced } from '@better-effect/otel';",
      "const a = op('loadA')(async () => 1);",
      "export const one = traced('load', a);",
      "export const two = traced('load', a);",
      "export const three = traced('load', a);",
    ),
  },
  ...hiddenSpanCases(
    { parameter: 'SPW-28', constant: 'SPW-29', namespace: 'SPW-30', nestedVar: 'SPW-31' },
    ['declare const base: never;'],
    (span) => [`${span}('load', base);`, `${span}('load', base);`, `${span}('load', base);`],
  ),
  {
    name: '[SPW-32] valid, span names that differ only in spaces are different combinations',
    code: spanCopies(
      "withSpan('load one', a)",
      "withSpan('loadone', a)",
      "withSpan('load  one', a)",
    ),
  },
  {
    name: '[SPW-33] valid, template span names that differ only in spaces are different combinations',
    code: spanCopies(
      'withSpan(`load one`, a)',
      'withSpan(`loadone`, a)',
      'withSpan(`load  one`, a)',
    ),
  },
  {
    name: '[SPW-34] valid, an underscore between digits is a part of the span name',
    code: spanCopies("withSpan('job1_0', a)", "withSpan('job10', a)", "withSpan('job1_0', a)"),
  },
  {
    name: '[SPW-35] valid, retries of spans whose names differ only in spaces are different combinations',
    code: spanCopies(
      "retry(withSpan('load one', a), { times: 2 })",
      "retry(withSpan('loadone', a), { times: 2 })",
      "retry(withSpan('load  one', a), { times: 2 })",
    ),
  },
  {
    name: '[SPW-36] valid, retries of spans whose template names differ only in spaces are different combinations',
    code: spanCopies(
      'retry(withSpan(`load one`, a), { times: 2 })',
      'retry(withSpan(`loadone`, a), { times: 2 })',
      'retry(withSpan(`load  one`, a), { times: 2 })',
    ),
  },
  {
    name: '[SPW-37] valid, retries of spans whose names differ in an underscore between digits are different combinations',
    code: spanCopies(
      "retry(withSpan('job1_0', a), { times: 2 })",
      "retry(withSpan('job10', a), { times: 2 })",
      "retry(withSpan('job1_0', a), { times: 2 })",
    ),
  },
  {
    name: '[SPW-38] valid, an underscore between digits is a part of an option key',
    code: spanCopies(
      "withSpan('load', a, { attributes: { job1_0: 1 } })",
      "withSpan('load', a, { attributes: { job10: 1 } })",
      "withSpan('load', a, { attributes: { job1_0: 1 } })",
    ),
  },
  {
    name: '[SPW-45] [regression] valid, an underscore between letters is a part of the span name',
    code: spanCopies("withSpan('job_a', a)", "withSpan('joba', a)", "withSpan('job_a', a)"),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[suggest-extract] the third copy of the same wrapper combination is reported',
    code: lines(
      "import { op, timeout } from '@better-effect/core';",
      "import { retry } from '@better-effect/schedule';",
      'const a = op()(async () => 1);',
      'const b = op()(async () => 2);',
      'const c = op()(async () => 3);',
      'export const one = retry(timeout(a, 5_000), { times: 3, delay: 100 });',
      'export const two = retry(timeout(b, 5000), { times: 3, delay: 100 });',
      'export const three = retry(timeout(c, 5_000), { times: 3, delay: 100 });',
    ),
    errors: [
      reportAt('repeatedPolicy', 8, 22, {
        combination: 'retry(timeout(·,5000),{times:3,delay:100})',
        count: 3,
      }),
    ],
    output: null,
  },
  {
    name: '[suggest-extract] from the threshold on every further copy is reported with a running count',
    code: lines(
      "import { op, timeout } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'const b = op()(async () => 2);',
      'export const p1 = timeout(a, 1_000);',
      'export const p2 = timeout(b, 1_000);',
      'export const p3 = timeout(b, 1_000);',
      'export const p4 = timeout(a, 1_000);',
    ),
    errors: [
      reportAt('repeatedPolicy', 6, 19, { combination: 'timeout(·,1000)', count: 3 }),
      reportAt('repeatedPolicy', 7, 19, { combination: 'timeout(·,1000)', count: 4 }),
    ],
    output: null,
  },
  {
    name: '[suggest-extract] a raw library call repeated three times outside an airlock is reported on the third',
    code: lines(
      "import stripe from 'stripe-client';",
      'declare const amount: number;',
      'export async function a() {',
      '  await stripe.charges.create({ amount });',
      '  await stripe.charges.create({ amount: 1 });',
      '  return stripe.charges.create({ amount: 2 });',
      '}',
    ),
    errors: [reportAt('repeatedRawCall', 6, 10, { callee: 'stripe.charges.create', count: 3 })],
    output: null,
  },
  {
    name: '[suggest-extract] option minRepeats: 2 reports the second copy',
    code: lines(
      "import { op, timeout } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'export const one = timeout(a, 3_000);',
      'export const two = timeout(a, 3_000);',
    ),
    options: [{ minRepeats: 2 }],
    errors: [reportAt('repeatedPolicy', 4, 20, { combination: 'timeout(·,3000)', count: 2 })],
    output: null,
  },
  {
    name: '[suggest-extract] option policyFiles: the default module is no longer exempt',
    code: lines(
      "import { op, timeout } from '@better-effect/core';",
      'const a = op()(async () => 1);',
      'export const one = timeout(a, 6_000);',
      'export const two = timeout(a, 6_000);',
      'export const three = timeout(a, 6_000);',
    ),
    filename: 'src/policies.ts',
    options: [{ policyFiles: ['presets'] }],
    errors: [reportAt('repeatedPolicy', 5, 22, { combination: 'timeout(·,6000)', count: 3 })],
    output: null,
  },
  {
    name: '[suggest-extract] three ts.createSourceFile calls still are a repeated raw call',
    code: lines(
      "import ts from 'typescript';",
      "export const a = ts.createSourceFile('a.ts', '', ts.ScriptTarget.Latest);",
      "export const b = ts.createSourceFile('b.ts', '', ts.ScriptTarget.Latest);",
      "export const c = ts.createSourceFile('c.ts', '', ts.ScriptTarget.Latest);",
    ),
    filename: 'src/create-source-file.ts',
    errors: [reportAt('repeatedRawCall', 4, 18, { callee: 'ts.createSourceFile', count: 3 })],
    output: null,
  },
  {
    name: '[suggest-extract] three git.isIgnored calls from a library other than typescript are reported',
    code: lines(
      "import git from 'simple-git';",
      "export const a = git.isIgnored('a');",
      "export const b = git.isIgnored('b');",
      "export const c = git.isIgnored('c');",
    ),
    filename: 'src/is-ignored.ts',
    errors: [reportAt('repeatedRawCall', 4, 18, { callee: 'git.isIgnored', count: 3 })],
    output: null,
  },
  {
    name: '[suggest-extract] rstest calls repeated in a file that is not a test file are reported',
    code: lines(
      "import { rs } from '@rstest/core';",
      'export const a = rs.restoreAllMocks();',
      'export const b = rs.restoreAllMocks();',
      'export const c = rs.restoreAllMocks();',
    ),
    filename: 'src/rstest-outside-tests.ts',
    errors: [reportAt('repeatedRawCall', 4, 18, { callee: 'rs.restoreAllMocks', count: 3 })],
    output: null,
  },
  {
    name: '[suggest-extract] a non-rstest library call repeated in a test file is reported',
    code: lines(
      "import stripe from 'stripe-client';",
      'export const a = stripe.charges.create({});',
      'export const b = stripe.charges.create({});',
      'export const c = stripe.charges.create({});',
    ),
    filename: 'src/stripe-calls.spec.ts',
    errors: [reportAt('repeatedRawCall', 4, 18, { callee: 'stripe.charges.create', count: 3 })],
    output: null,
  },
  {
    name: '[suggest-extract] same output in all hosts',
    code: lines(
      "import { shield, timeout } from '@better-effect/core';",
      'declare const x: never;',
      'export const s1 = shield(timeout(x, 800));',
      'export const s2 = shield(timeout(x, 800));',
      'export const s3 = shield(timeout(x, 800));',
    ),
    errors: [
      reportAt('repeatedPolicy', 5, 19, { combination: 'shield(timeout(·,800))', count: 3 }),
    ],
    output: null,
  },
  {
    name: '[SPW-10] three copies of the same withSpan call are reported',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import { withSpan } from '@better-effect/opentelemetry';",
      "const a = op('loadA')(async () => 1);",
      "export const one = withSpan('load', a);",
      "export const two = withSpan('load', a);",
      "export const three = withSpan('load', a);",
    ),
    errors: [reportAt('repeatedPolicy', 6, 22, { combination: "withSpan('load',·)", count: 3 })],
    output: null,
  },
  {
    name: '[SPW-39] spaces between tokens and separators in numbers do not make a combination different',
    code: spanCopies(
      "withSpan('load one', a, { attributes: { size: 1_000 } })",
      "withSpan( 'load one' , a, {attributes:{size:1000}})",
      "withSpan('load one', a, { attributes: { size: 1000 } })",
    ),
    errors: [
      reportAt('repeatedPolicy', 7, 22, {
        combination: "withSpan('load one',·,{attributes:{size:1000}})",
        count: 3,
      }),
    ],
    output: null,
  },
  {
    name: '[SPW-40] a separator between hexadecimal letters does not make a combination different',
    code: spanCopies(
      "withSpan('load', a, { attributes: { size: 0xA_B } })",
      "withSpan('load', a, { attributes: { size: 0xAB } })",
      "withSpan('load', a, { attributes: { size: 0xA_B } })",
    ),
    errors: [
      reportAt('repeatedPolicy', 7, 22, {
        combination: "withSpan('load',·,{attributes:{size:0xAB}})",
        count: 3,
      }),
    ],
    output: null,
  },
  {
    name: '[SPW-41] a separator beside one hexadecimal letter does not make a combination different',
    code: spanCopies(
      "withSpan('load', a, { attributes: { low: 0x1_A, high: 0xA_1 } })",
      "withSpan('load', a, { attributes: { low: 0x1A, high: 0xA1 } })",
      "withSpan('load', a, { attributes: { low: 0x1_A, high: 0xA_1 } })",
    ),
    errors: [
      reportAt('repeatedPolicy', 7, 22, {
        combination: "withSpan('load',·,{attributes:{low:0x1A,high:0xA1}})",
        count: 3,
      }),
    ],
    output: null,
  },
  {
    name: '[SPW-60] [regression] a default uses the import before a const of the body',
    code: lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      'declare const work: never;',
      "function go(x = [withSpan('load', work), withSpan('load', work), withSpan('load', work)]) { const withSpan = 0; }",
    ),
    errors: [reportAt('repeatedPolicy', 3, 66, { combination: "withSpan('load',·)", count: 3 })],
    output: null,
  },
  {
    name: '[SPW-61] [regression] a default uses the import before a const of another name',
    code: lines(
      "import { withSpan } from '@better-effect/opentelemetry';",
      'declare const work: never;',
      "function go(x = [withSpan('load', work), withSpan('load', work), withSpan('load', work)]) { const other = 0; }",
    ),
    errors: [reportAt('repeatedPolicy', 3, 66, { combination: "withSpan('load',·)", count: 3 })],
    output: null,
  },
];

runRuleCases(
  'suggest-extract',
  createSuggestExtractRule,
  { valid: isolated(valid), invalid: isolated(invalid) },
  { hosts: ['eslint', 'oxlint'] },
);
