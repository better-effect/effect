import { eslintCompatPlugin } from '@oxlint/plugins';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import tseslint from 'typescript-eslint';
import { noWeakmapSideTableRule } from '../../src/rules/no-weakmap-side-table.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';

const SAMPLE_FILE = 'src/table.ts';
const PLUGIN_NAME = '@better-effect';
const RULE_NAME = 'no-weakmap-side-table';
const RULE_ID = `${PLUGIN_NAME}/${RULE_NAME}`;
const DECISION_REASON = 'DL-226: the value must be invisible';
const IMPORT_LOCAL = "import { Local } from './local.ts';";

function source(...lines: readonly string[]): string {
  return lines.join('\n');
}

function accepted(name: string, code: string): ValidCase {
  return { name, code, filename: SAMPLE_FILE };
}

function reported(name: string, code: string, errors: readonly ExpectedReport[]): InvalidCase {
  return { name, code, errors, filename: SAMPLE_FILE };
}

function table(name: 'WeakMap' | 'WeakSet', line?: number, column?: number): ExpectedReport {
  return line === undefined || column === undefined
    ? report('sideTable', { name })
    : reportAt('sideTable', line, column, { name });
}

const invalid: InvalidCase[] = [
  reported(
    '[WS-01] a module-level WeakMap that is only set and read is one side table',
    source(
      'const t = new WeakMap<object, number>();',
      't.set({}, 1);',
      'export const read = t.get({});',
    ),
    [table('WeakMap', 1, 11)],
  ),
  reported(
    '[WS-02] an exported WeakSet is one side table',
    source(
      'export const s = new WeakSet<object>();',
      's.add({});',
      'export const has = s.has({});',
    ),
    [table('WeakSet', 1, 18)],
  ),
  reported(
    '[WS-02] a default exported WeakMap is one side table',
    'export default new WeakMap();',
    [table('WeakMap', 1, 16)],
  ),
  reported(
    '[WS-04] a static field is made once when the module loads',
    'export class Registry { static cache = new WeakMap<object, number>(); }',
    [table('WeakMap')],
  ),
  reported(
    '[WS-04] a static block is made once when the module loads',
    'export class Block { static { const seen = new WeakSet<object>(); void seen; } }',
    [table('WeakSet')],
  ),
  reported(
    '[WS-04] a namespace body of a top-level declaration is made once when the module loads',
    'export namespace Space { export const entries = new WeakMap<object, number>(); }',
    [table('WeakMap')],
  ),
  reported(
    '[WS-05] a stable alias of WeakMap is reported with the global name',
    source('const W = WeakMap;', 'export const t = new W();'),
    [table('WeakMap')],
  ),
  reported(
    '[WS-05] a stable alias of a stable alias is reported with the global name',
    source('const W = WeakSet;', 'const V = W;', 'export const t = new V();'),
    [table('WeakSet')],
  ),
  reported(
    '[WS-05] an alias whose second initialiser names an alias declared after it is still stable',
    source('var A = WeakMap;', 'var B = WeakMap;', 'var A = B;', 'export const cache = new A();'),
    [table('WeakMap')],
  ),
  reported(
    '[WS-05] globalThis.WeakMap is the global',
    'export const t = new globalThis.WeakMap();',
    [table('WeakMap')],
  ),
  reported('[WS-05] self.WeakSet is the global', 'export const s = new self.WeakSet();', [
    table('WeakSet'),
  ]),
  reported(
    '[WS-05] a construction through an erased type wrapper is the global',
    'export const t = new (WeakMap as WeakMapConstructor)();',
    [table('WeakMap')],
  ),
  reported(
    '[WS-07] an alias that is initialised with itself ends the run and reports the construction once',
    source('var A = WeakMap;', 'var A = A;', 'new A();'),
    [table('WeakMap')],
  ),
];

const valid: ValidCase[] = [
  accepted(
    '[WS-03] a construction inside a function declaration is not module level',
    'export function make() { return new WeakMap<object, number>(); }',
  ),
  accepted(
    '[WS-03] a construction inside an arrow factory is not module level',
    'export const make = () => new WeakSet<object>();',
  ),
  accepted(
    '[WS-03] a construction inside an object method such as createOnce is not module level',
    'export const rule = { createOnce() { const seen = new WeakMap(); return seen; } };',
  ),
  accepted(
    '[WS-03] an instance field and an instance accessor are not module level',
    'export class Holder { cache = new WeakMap<object, number>(); accessor seen = new WeakSet<object>(); }',
  ),
  accepted(
    '[WS-06] an imported WeakMap is not the global',
    source("import { WeakMap } from './local.ts';", 'export const t = new WeakMap();'),
  ),
  accepted(
    '[WS-06] a locally declared WeakSet is not the global',
    source('const WeakSet = class {};', 'export const s = new WeakSet();'),
  ),
  accepted(
    '[WS-06] a type annotation is not a construction',
    'export let annotated: WeakMap<object, number> | undefined;',
  ),
  accepted(
    '[WS-06] an alias that is only constructed inside a function is not module level',
    source('const W = WeakMap;', 'export function make() { return new W(); }'),
  ),
  accepted('[WS-06] a Map is not a side table', 'export const t = new Map<object, number>();'),
  accepted(
    '[WS-06] a property under a Symbol.for key is the replacement the rule asks for',
    source(
      'declare const target: object;',
      "Object.defineProperty(target, Symbol.for('@better-effect/core/ending'), { value: 1, enumerable: false, writable: false });",
    ),
  ),
  accepted(
    '[WS-06] a variable that a later write gives another value is not the global',
    source(IMPORT_LOCAL, 'let W = WeakMap;', 'W = Local;', 'export const c = new W();'),
  ),
  accepted(
    '[WS-06] a var that is declared again with another value is not the global',
    source(IMPORT_LOCAL, 'var A = WeakMap;', 'var A = Local;', 'export const c = new A();'),
  ),
  accepted(
    '[WS-06] an alias whose other initialiser names a variable that is removed is removed too',
    source(
      IMPORT_LOCAL,
      'var A = WeakMap;',
      'var B = WeakMap;',
      'var A = B;',
      'var B = Local;',
      'export const cache = new A();',
    ),
  ),
];

runRuleCases(
  'no-weakmap-side-table',
  noWeakmapSideTableRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

function eslintMessagesOf(code: string): readonly Linter.LintMessage[] {
  const plugin = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-no-weakmap-side-table' },
    rules: { [RULE_NAME]: noWeakmapSideTableRule },
  });
  return new Linter().verify(
    code,
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        linterOptions: { reportUnusedDisableDirectives: 'off' },
        plugins: {
          [PLUGIN_NAME]: { rules: plugin.rules as unknown as Record<string, Rule.RuleModule> },
        },
        rules: { [RULE_ID]: 'error' },
      },
    ],
    SAMPLE_FILE,
  );
}

function reportsOf(code: string): readonly (readonly [string | undefined, number])[] {
  return eslintMessagesOf(code).map((message) => [message.messageId, message.line]);
}

const TABLE_LINE = 'export const t = new WeakMap();';

const UNDECIDED_DIRECTIVES: readonly (readonly [string, string])[] = [
  ['no reason', `// eslint-disable-next-line ${RULE_ID}`],
  [
    'a reason without a decision id',
    `// eslint-disable-next-line ${RULE_ID} -- the value must be invisible`,
  ],
  ['the block comment form', `/* eslint-disable-next-line ${RULE_ID} */`],
  [
    'the rule listed with another rule',
    `// eslint-disable-next-line no-console, ${RULE_ID} -- because`,
  ],
];

const FOREIGN_SPELLINGS: readonly (readonly [string, string])[] = [
  ['oxlint', `// oxlint-disable-next-line ${RULE_ID}`],
  ['rslint', `// rslint-disable-next-line ${RULE_ID}`],
];

describe('no-weakmap-side-table directives in an ESLint configuration', () => {
  it('[WS-08] a disable-next-line directive that cites a decision id silences the table and is not reported (valid)', () => {
    const code = source(`// eslint-disable-next-line ${RULE_ID} -- ${DECISION_REASON}`, TABLE_LINE);

    expect(eslintMessagesOf(code)).toStrictEqual([]);
  });

  for (const [what, directive] of UNDECIDED_DIRECTIVES) {
    it(`[WS-09] a disable-next-line directive with ${what} is reported once, on the comment (invalid)`, () => {
      expect(reportsOf(source(directive, TABLE_LINE))).toStrictEqual([
        ['disableWithoutDecision', 1],
      ]);
    });
  }

  for (const [host, directive] of FOREIGN_SPELLINGS) {
    it(`[WS-09] the ${host} spelling is not read by ESLint, so the directive is reported beside the table (edge)`, () => {
      expect(reportsOf(source(directive, TABLE_LINE))).toStrictEqual([
        ['disableWithoutDecision', 1],
        ['sideTable', 2],
      ]);
    });
  }

  it('[WS-09] a disable-next-line directive that does not name the rule is not reported (edge)', () => {
    expect(reportsOf(source('// eslint-disable-next-line no-console', TABLE_LINE))).toStrictEqual([
      ['sideTable', 2],
    ]);
  });
});
