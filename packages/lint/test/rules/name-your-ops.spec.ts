import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import type { ExpectedReport, ExpectedSuggestion } from '../support/cases.ts';
import { nameYourOpsRule } from '../../src/rules/name-your-ops.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const IMPORT = "import { op } from '@better-effect/core';";

const suggest = (
  base: ExpectedReport,
  suggestions: readonly ExpectedSuggestion[],
): ExpectedReport => ({ ...base, suggestions });

const naming = (output: string): readonly ExpectedSuggestion[] => [
  { messageId: 'nameFromBinding', output },
];

const valid: ValidCase[] = [
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
  {
    name: '[name-your-ops] valid, a literal name argument names the op, whatever the body is',
    code: lines(
      IMPORT,
      "export const a = op('chargeCard')(async () => 1);",
      "export const b = op<{ deps: object }>('audit')(async function audit() {",
      '  return 2;',
      '});',
    ),
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
  {
    name: '[name-your-ops] valid, builds of other packages are not judged',
    code: lines(
      "import { op as other } from 'some-other-lib';",
      'export const foreign = other()(async () => 1);',
    ),
  },
];

const invalid: InvalidCase[] = [
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50 @DV-37
  {
    name: '[name-your-ops] an op without a name argument bound to a constant is reported and the binding name is suggested',
    code: lines(IMPORT, 'export const load = op()(async (ctx) => {', '  return ctx.deps;', '});'),
    errors: [
      suggest(
        reportAt('unnamedOp', 2, 21),
        naming(
          lines(
            IMPORT,
            "export const load = op('load')(async (ctx) => {",
            '  return ctx.deps;',
            '});',
          ),
        ),
      ),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
  {
    name: '[name-your-ops] a spec type argument stays when the name is inserted',
    code: lines(
      IMPORT,
      'type Spec = { deps: { id: string } };',
      'const readId = op<Spec>()(async (ctx: { deps: { id: string } }): Promise<string> => {',
      '  return ctx.deps.id;',
      '});',
      'export { readId };',
    ),
    errors: [
      suggest(
        reportAt('unnamedOp', 3, 16),
        naming(
          lines(
            IMPORT,
            'type Spec = { deps: { id: string } };',
            "const readId = op<Spec>('readId')(async (ctx: { deps: { id: string } }): Promise<string> => {",
            '  return ctx.deps.id;',
            '});',
            'export { readId };',
          ),
        ),
      ),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
  {
    name: '[name-your-ops] a named body function alone no longer names the op, its name moves into the argument',
    code: lines(
      IMPORT,
      'export const load = op()(async function load(ctx) {',
      '  return ctx.deps;',
      '});',
      'export default op()(async function charge() {',
      '  return 1;',
      '});',
    ),
    errors: [
      suggest(
        reportAt('unnamedOp', 2, 21),
        naming(
          lines(
            IMPORT,
            "export const load = op('load')(async function load(ctx) {",
            '  return ctx.deps;',
            '});',
            'export default op()(async function charge() {',
            '  return 1;',
            '});',
          ),
        ),
      ),
      suggest(
        reportAt('unnamedOp', 5, 16),
        naming(
          lines(
            IMPORT,
            'export const load = op()(async function load(ctx) {',
            '  return ctx.deps;',
            '});',
            "export default op('charge')(async function charge() {",
            '  return 1;',
            '});',
          ),
        ),
      ),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
  {
    name: '[name-your-ops] an anonymous function expression and an expression-bodied arrow get the binding name',
    code: lines(
      IMPORT,
      'export const stamp = op()(async function (ctx) {',
      '  return ctx;',
      '});',
      'export const one = op()(async () => 1);',
    ),
    errors: [
      suggest(
        reportAt('unnamedOp', 2, 22),
        naming(
          lines(
            IMPORT,
            "export const stamp = op('stamp')(async function (ctx) {",
            '  return ctx;',
            '});',
            'export const one = op()(async () => 1);',
          ),
        ),
      ),
      suggest(
        reportAt('unnamedOp', 5, 20),
        naming(
          lines(
            IMPORT,
            'export const stamp = op()(async function (ctx) {',
            '  return ctx;',
            '});',
            "export const one = op('one')(async () => 1);",
          ),
        ),
      ),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
  {
    name: '[name-your-ops] a body that uses this or its own binding name still gets the suggestion, the body is not rewritten',
    code: lines(
      IMPORT,
      'export function build(this: { id: number }) {',
      '  const inner = op()(async () => {',
      '    return this.id;',
      '  });',
      '  return inner;',
      '}',
      'const again = op()(async ({ use }) => {',
      '  return use(again);',
      '});',
      'export { again };',
    ),
    errors: [
      suggest(
        reportAt('unnamedOp', 3, 17),
        naming(
          lines(
            IMPORT,
            'export function build(this: { id: number }) {',
            "  const inner = op('inner')(async () => {",
            '    return this.id;',
            '  });',
            '  return inner;',
            '}',
            'const again = op()(async ({ use }) => {',
            '  return use(again);',
            '});',
            'export { again };',
          ),
        ),
      ),
      suggest(
        reportAt('unnamedOp', 8, 15),
        naming(
          lines(
            IMPORT,
            'export function build(this: { id: number }) {',
            '  const inner = op()(async () => {',
            '    return this.id;',
            '  });',
            '  return inner;',
            '}',
            "const again = op('again')(async ({ use }) => {",
            '  return use(again);',
            '});',
            'export { again };',
          ),
        ),
      ),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
  {
    name: '[name-your-ops] an op that is not bound to a constant and has no named body function is reported without a suggestion',
    code: lines(
      "import { op, run } from '@better-effect/core';",
      'declare const deps: object;',
      'export const result = run(op()(async () => 1), deps);',
      'export default op()(async () => 2);',
    ),
    errors: [suggest(reportAt('unnamedOp', 3, 27), []), suggest(reportAt('unnamedOp', 4, 16), [])],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
  {
    name: '[name-your-ops] a body given as an identifier is judged too, the argument is needed',
    code: lines(
      IMPORT,
      'declare const body: () => Promise<number>;',
      'export const fromRef = op()(body);',
    ),
    errors: [
      suggest(
        reportAt('unnamedOp', 3, 24),
        naming(
          lines(
            IMPORT,
            'declare const body: () => Promise<number>;',
            "export const fromRef = op('fromRef')(body);",
          ),
        ),
      ),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
  {
    name: '[name-your-ops] an empty or blank string is no name, the suggestion replaces it with the binding name',
    code: lines(
      IMPORT,
      "export const blank = op('')(async () => 1);",
      "export const spaced = op('  ')(async () => 2);",
    ),
    errors: [
      suggest(
        reportAt('unnamedOp', 2, 22),
        naming(
          lines(
            IMPORT,
            "export const blank = op('blank')(async () => 1);",
            "export const spaced = op('  ')(async () => 2);",
          ),
        ),
      ),
      suggest(
        reportAt('unnamedOp', 3, 23),
        naming(
          lines(
            IMPORT,
            "export const blank = op('')(async () => 1);",
            "export const spaced = op('spaced')(async () => 2);",
          ),
        ),
      ),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:none @QG-02 @DL-50
  {
    name: '[name-your-ops] a template, an identifier or a call as name is reported without a suggestion',
    code: lines(
      IMPORT,
      'declare const dynamic: string;',
      'export const a = op(`audit`)(async () => 1);',
      'export const b = op(dynamic)(async () => 2);',
      'export const c = op(`x${dynamic}`)(async () => 3);',
      'export const d = op(String(dynamic))(async () => 4);',
    ),
    errors: [
      suggest(reportAt('unnamedOp', 3, 18), []),
      suggest(reportAt('unnamedOp', 4, 18), []),
      suggest(reportAt('unnamedOp', 5, 18), []),
      suggest(reportAt('unnamedOp', 6, 18), []),
    ],
    output: null,
  },
  // @rule:name-your-ops @phase3 @catalogue:42 @fix:suggest @QG-02 @DL-50
  {
    name: '[name-your-ops] same output in all hosts',
    code: lines(IMPORT, 'export const refund = op()(async (ctx) => {', '  return ctx.deps;', '});'),
    errors: [
      suggest(
        reportAt('unnamedOp', 2, 23),
        naming(
          lines(
            IMPORT,
            "export const refund = op('refund')(async (ctx) => {",
            '  return ctx.deps;',
            '});',
          ),
        ),
      ),
    ],
    output: null,
  },
];

runRuleCases('name-your-ops', nameYourOpsRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('name-your-ops options', () => {
  it('[name-your-ops] accepts no option', () => {
    expect(acceptsOptions('name-your-ops', nameYourOpsRule, [])).toBe(true);
  });
  it('[name-your-ops] rejects the removed option requireNameArgument and unknown properties', () => {
    expect(acceptsOptions('name-your-ops', nameYourOpsRule, [{ requireNameArgument: true }])).toBe(
      false,
    );
    expect(acceptsOptions('name-your-ops', nameYourOpsRule, [{ requireNameArgument: 'yes' }])).toBe(
      false,
    );
    expect(acceptsOptions('name-your-ops', nameYourOpsRule, [{ other: true }])).toBe(false);
  });
});
