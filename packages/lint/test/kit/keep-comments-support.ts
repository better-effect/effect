import assert from 'node:assert';
import { defineRule, eslintCompatPlugin } from '@oxlint/plugins';
import type { ESTree, FixFn, Fixer, Rule } from '@oxlint/plugins';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { isRecord } from '../../src/kit/ast.ts';
import { keepingComments } from '../../src/kit/keep-comments.ts';
import { eslintPluginOf } from '../harness.ts';

export type Fixing = (call: ESTree.CallExpression, source: string) => FixFn;

export interface Edit {
  readonly lead?: string;
  readonly target: string;
  readonly write: string;
}

export interface Probe {
  readonly fix?: Fixing;
  readonly offers?: readonly Fixing[];
}

export interface Settings {
  readonly filename?: string;
  readonly directivesChecked?: boolean;
}

export interface Report {
  readonly rule: string | null;
  readonly fixable: boolean;
  readonly offered: number;
}

const RULE_ID = 'probe/site';
const WITHHELD: readonly Report[] = [{ rule: RULE_ID, fixable: false, offered: 0 }];
export const TSX = 'file.tsx';
const HOST_DISABLE = ['eslint', 'disable'].join('-');
const HOST_ENABLE = ['eslint', 'enable'].join('-');
const OXLINT_DISABLE = ['oxlint', 'disable'].join('-');
const RSLINT_DISABLE = ['rslint', 'disable'].join('-');
const EXPECT_ERROR = ['@ts', 'expect-error'].join('-');
export const IGNORE_COMMENT = `/* ${['@ts', 'ignore'].join('-')} */`;
export const NEXT_LINE = `// ${HOST_DISABLE}-next-line no-undef\n`;
export const SAME_LINE = `// ${HOST_DISABLE}-line no-undef -- probe`;
export const SAME_LINE_BLOCK = `/* ${HOST_DISABLE}-line no-undef */`;
export const EXPECT_ERROR_LINE = `// ${EXPECT_ERROR} probe\n`;
export const NUMBERS_NEXT_LINE = `// ${HOST_DISABLE}-next-line no-magic-numbers\n`;
export const DISABLE_RANGE = `/* ${HOST_DISABLE} no-undef */`;
export const ENABLE_RANGE = `/* ${HOST_ENABLE} no-undef */`;
export const RANGE_DIRECTIVES: readonly string[] = [
  DISABLE_RANGE,
  `// ${HOST_DISABLE}-next-line no-undef`,
  `// ${OXLINT_DISABLE}-line no-undef`,
  `// ${RSLINT_DISABLE}-line no-undef`,
  `// ${EXPECT_ERROR} probe`,
  IGNORE_COMMENT,
];

export const replacing =
  (write: string): Fixing =>
  (call) =>
  (fixer) =>
    fixer.replaceText(call, write);

export const editing =
  (...edits: readonly Edit[]): Fixing =>
  (_call, source) =>
    function* (fixer: Fixer) {
      for (const { lead = '', target, write } of edits) {
        const found = source.indexOf(`${lead}${target}`);
        assert(found >= 0, `no ${lead}${target} in the probe source`);
        const start = found + lead.length;
        yield fixer.replaceTextRange([start, start + target.length], write);
      }
    };

export function probe({ fix, offers = [] }: Probe): Rule {
  return keepingComments(
    defineRule({
      meta: {
        type: 'suggestion',
        fixable: 'code',
        hasSuggestions: true,
        schema: [],
        messages: { site: 'site', offer: 'offer' },
      },
      createOnce(context) {
        return {
          CallExpression(call) {
            if (call.callee.type !== 'Identifier' || call.callee.name !== 'old') return;
            const source = context.sourceCode.text;
            context.report({
              node: call,
              messageId: 'site',
              ...(fix === undefined ? {} : { fix: fix(call, source) }),
              ...(offers.length === 0
                ? {}
                : {
                    suggest: offers.map((offer) => ({
                      messageId: 'offer',
                      fix: offer(call, source),
                    })),
                  }),
            });
          },
        };
      },
    }),
  );
}

export const replacingProbe = (write: string): Rule => probe({ fix: replacing(write) });
export const editingProbe = (...edits: readonly Edit[]): Rule => probe({ fix: editing(...edits) });

function configOf(rule: Rule, directivesChecked: boolean): Linter.Config[] {
  const plugin = eslintCompatPlugin({ meta: { name: 'probe' }, rules: { site: rule } });
  return [
    {
      files: ['**/*.ts', '**/*.tsx'],
      languageOptions: { parser: tseslint.parser, globals: { old: 'readonly', next: 'readonly' } },
      linterOptions: { reportUnusedDisableDirectives: directivesChecked ? 'error' : 'off' },
      plugins: { probe: eslintPluginOf(plugin) },
      rules: { [RULE_ID]: 'error', ...(directivesChecked ? { 'no-undef': 'error' } : {}) },
    },
  ];
}

export function verified(rule: Rule, code: string, filename = 'file.ts'): Linter.LintMessage[] {
  return new Linter().verify(code, configOf(rule, false), filename);
}

export function fixed(rule: Rule, code: string, settings: Settings = {}): Linter.FixReport {
  const { filename = 'file.ts', directivesChecked = false } = settings;
  return new Linter().verifyAndFix(code, configOf(rule, directivesChecked), filename);
}

const reportsOf = (messages: readonly Linter.LintMessage[]): Report[] =>
  messages.map((message) => ({
    rule: message.ruleId,
    fixable: message.fix !== undefined,
    offered: message.suggestions?.length ?? 0,
  }));

export function outcome(
  rule: Rule,
  code: string,
  settings: Settings = {},
): { output: string; reports: readonly Report[] } {
  const { output, messages } = fixed(rule, code, settings);
  return { output, reports: reportsOf(messages) };
}

export const untouched = (code: string): { output: string; reports: readonly Report[] } => ({
  output: code,
  reports: WITHHELD,
});

export function commentValues(code: string, filename = 'file.ts'): string[] {
  const parse: unknown = Reflect.get(tseslint.parser, 'parseForESLint');
  assert(typeof parse === 'function', 'the parser has no parseForESLint');
  const parsed: unknown = Reflect.apply(parse, tseslint.parser, [
    code,
    { comment: true, filePath: filename, ecmaFeatures: { jsx: filename.endsWith('.tsx') } },
  ]);
  assert(isRecord(parsed) && isRecord(parsed['ast']), 'the parser returned no syntax tree');
  const comments = parsed['ast']['comments'];
  assert(Array.isArray(comments), 'the syntax tree holds no comment list');
  return comments.map((comment: unknown) => {
    assert(isRecord(comment) && typeof comment['value'] === 'string', 'a comment has no text');
    return comment['value'];
  });
}

export function offeredResult(rule: Rule, code: string): string {
  const offer = verified(rule, code)[0]?.suggestions?.[0];
  assert(offer !== undefined, 'the probe offered no suggestion');
  const [start, end] = offer.fix.range;
  return `${code.slice(0, start)}${offer.fix.text}${code.slice(end)}`;
}
