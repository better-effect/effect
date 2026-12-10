import { join } from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { RuleTester as OxlintRuleTester } from 'oxlint/plugins-dev';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { lintWith } from '../support/parse.ts';
import {
  DEFAULT_PURE_MEMBERS,
  createSuggestExtractRule,
  suggestExtractRule,
} from '../../src/rules/suggest-extract.ts';

const lines = (...rows: string[]): string => rows.join('\n');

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
];

runRuleCases(
  'suggest-extract',
  createSuggestExtractRule,
  { valid: isolated(valid), invalid: isolated(invalid) },
  { hosts: ['eslint', 'oxlint'] },
);

describe('suggest-extract across files', () => {
  it('[suggest-extract] cross-file, copies split over two files are counted together and reported in the later file', () => {
    const rule = createSuggestExtractRule();
    const first = lintWith(
      rule,
      lines(
        "import { timeout } from '@better-effect/core';",
        'declare const op1: never;',
        'export const first = timeout(op1, 9_200);',
        'export const second = timeout(op1, 9_200);',
      ),
      [],
      'src/a.ts',
    );
    expect(first.map((message) => message.messageId)).toStrictEqual([]);
    const second = lintWith(
      rule,
      lines(
        "import { timeout } from '@better-effect/core';",
        'declare const op2: never;',
        'export const third = timeout(op2, 9_200);',
      ),
      [],
      'src/b.ts',
    );
    expect(
      second.map((message) => [message.messageId, message.line, message.column]),
    ).toStrictEqual([['repeatedPolicy', 3, 22]]);
    expect(second[0]?.message).toContain('timeout(·,9200)');
    expect(second[0]?.message).toContain('3 times');
  });
  it('[suggest-extract] a re-lint of the same file does not count its own earlier copies again', () => {
    const code = lines(
      "import { timeout } from '@better-effect/core';",
      'declare const op3: never;',
      'export const only = timeout(op3, 9_500);',
    );
    const rule = createSuggestExtractRule();
    expect(lintWith(rule, code, [], 'src/a.ts').map((message) => message.messageId)).toStrictEqual(
      [],
    );
    expect(lintWith(rule, code, [], 'src/a.ts').map((message) => message.messageId)).toStrictEqual(
      [],
    );
  });
});

const FIRST_FILE_COPIES = lines(
  "import { timeout } from '@better-effect/core';",
  'declare const left: never;',
  'export const one = timeout(left, 9_100);',
  'export const two = timeout(left, 9_100);',
);

const SECOND_FILE_COPY = lines(
  "import { timeout } from '@better-effect/core';",
  'declare const right: never;',
  'export const three = timeout(right, 9_100);',
);

describe('suggest-extract rule objects', () => {
  it('[MS-07][regression] one rule object counts copies across its files', () => {
    const rule = createSuggestExtractRule();
    lintWith(rule, FIRST_FILE_COPIES, [], 'src/left.ts');
    const second = lintWith(rule, SECOND_FILE_COPY, [], 'src/right.ts');
    expect(second.map((message) => message.messageId)).toStrictEqual(['repeatedPolicy']);
    expect(second[0]?.message).toContain('timeout(·,9100)');
  });

  it('[MS-07] two rule objects never share a count', () => {
    lintWith(createSuggestExtractRule(), FIRST_FILE_COPIES, [], 'src/left.ts');
    const second = lintWith(createSuggestExtractRule(), SECOND_FILE_COPY, [], 'src/right.ts');
    expect(second.map((message) => message.messageId)).toStrictEqual([]);
  });
});

describe('suggest-extract options', () => {
  it('[suggest-extract] accepts no option and both properties', () => {
    expect(acceptsOptions('suggest-extract', createSuggestExtractRule(), [])).toBe(true);
    expect(
      acceptsOptions('suggest-extract', createSuggestExtractRule(), [
        { minRepeats: 4, policyFiles: ['policies', 'presets'], pureMembers: ['forEachChild'] },
      ]),
    ).toBe(true);
  });
  it('[suggest-extract] rejects an empty pureMembers entry and a non-array pureMembers', () => {
    expect(
      acceptsOptions('suggest-extract', createSuggestExtractRule(), [{ pureMembers: [''] }]),
    ).toBe(false);
    expect(
      acceptsOptions('suggest-extract', createSuggestExtractRule(), [
        { pureMembers: 'forEachChild' },
      ]),
    ).toBe(false);
  });
  it('[suggest-extract] the default pureMembers list is exactly forEachChild, getNameOfDeclaration and getCombinedModifierFlags', () => {
    expect(DEFAULT_PURE_MEMBERS).toStrictEqual([
      'forEachChild',
      'getNameOfDeclaration',
      'getCombinedModifierFlags',
    ]);
  });
  it('[suggest-extract] rejects one repeat, a fraction, an empty entry and an unknown property', () => {
    expect(acceptsOptions('suggest-extract', createSuggestExtractRule(), [{ minRepeats: 1 }])).toBe(
      false,
    );
    expect(
      acceptsOptions('suggest-extract', createSuggestExtractRule(), [{ minRepeats: 2.5 }]),
    ).toBe(false);
    expect(
      acceptsOptions('suggest-extract', createSuggestExtractRule(), [{ policyFiles: [''] }]),
    ).toBe(false);
    expect(acceptsOptions('suggest-extract', createSuggestExtractRule(), [{ other: true }])).toBe(
      false,
    );
  });
});

const THREE_COPIES = lines(
  "import { timeout } from '@better-effect/core';",
  'declare const target: never;',
  'export const one = timeout(target, 9_000);',
  'export const two = timeout(target, 9_000);',
  'export const three = timeout(target, 9_000);',
);

const FACTORY_FILE = join(CASE_DIR, 'factory.ts');
const THIRD_COPY_LINE = 5;
const THIRD_COPY_COLUMN = 22;
const COMBINATION = 'timeout(·,9000)';
const COPY_COUNT = 3;

describe('suggest-extract rule factory', () => {
  it('[suggest-extract] the factory returns a new rule object on every call, with the meta of the shared rule', () => {
    const first = createSuggestExtractRule();
    const second = createSuggestExtractRule();

    expect(first).not.toBe(second);
    expect(first).not.toBe(suggestExtractRule);
    expect(second).not.toBe(suggestExtractRule);
    expect(first.meta).toStrictEqual(suggestExtractRule.meta);
    expect(second.meta).toStrictEqual(suggestExtractRule.meta);
  });

  it('[suggest-extract] a rule from the factory reports the third copy under ESLint', () => {
    const messages = lintWith(createSuggestExtractRule(), THREE_COPIES, [], FACTORY_FILE);

    expect(messages.map(({ messageId, line, column }) => [messageId, line, column])).toStrictEqual([
      ['repeatedPolicy', THIRD_COPY_LINE, THIRD_COPY_COLUMN],
    ]);
    expect(messages[0]?.message).toContain(COMBINATION);
    expect(messages[0]?.message).toContain(`${String(COPY_COUNT)} times`);
  });

  it('[suggest-extract] a rule from the factory reports the third copy under oxlint', () => {
    OxlintRuleTester.describe = (_title, run) => {
      run();
    };
    OxlintRuleTester.it = (_title, run) => {
      run();
    };
    const tester = new OxlintRuleTester({
      eslintCompat: true,
      languageOptions: { parserOptions: { lang: 'ts' } },
    });
    expect(() => {
      tester.run('suggest-extract factory', createSuggestExtractRule(), {
        valid: [],
        invalid: [
          {
            code: THREE_COPIES,
            filename: FACTORY_FILE,
            output: null,
            errors: [
              {
                messageId: 'repeatedPolicy',
                line: THIRD_COPY_LINE,
                column: THIRD_COPY_COLUMN,
                data: { combination: COMBINATION, count: COPY_COUNT },
              },
            ],
          },
        ],
      });
    }).not.toThrow();
  });

  it('[suggest-extract] a rule from the factory accepts the defaults and rejects one repeat', () => {
    expect(acceptsOptions('suggest-extract', createSuggestExtractRule(), [])).toBe(true);
    expect(acceptsOptions('suggest-extract', createSuggestExtractRule(), [{ minRepeats: 1 }])).toBe(
      false,
    );
  });
});
