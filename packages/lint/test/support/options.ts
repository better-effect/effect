import { eslintCompatPlugin } from '@oxlint/plugins';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import { panic, settleSync } from '@better-effect/kernel';
import { isRecord } from '../../src/kit/ast.ts';
import type { YagniRule } from '../../src/kit/create-rule.ts';

function isRuleModule(value: unknown): value is Rule.RuleModule {
  return isRecord(value) && typeof value['create'] === 'function';
}

function eslintRulesOf(
  rulesByName: Readonly<Record<string, YagniRule>>,
): Record<string, Rule.RuleModule> {
  const plugin = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-options' },
    rules: { ...rulesByName },
  });
  const compiled: Record<string, Rule.RuleModule> = {};
  for (const [name, rule] of Object.entries(plugin.rules)) {
    if (!isRuleModule(rule)) return panic(new Error(`rule ${name} did not compile`));
    compiled[name] = rule;
  }
  return compiled;
}

export function optionsError(
  name: string,
  rule: YagniRule,
  options: readonly unknown[],
): string | undefined {
  const eslintRules = eslintRulesOf({ [name]: rule });
  const linter = new Linter();
  const settled = settleSync(() =>
    linter.verify(
      '',
      [
        {
          files: ['**/*.ts'],
          plugins: { h: { rules: eslintRules } },
          rules: { [`h/${name}`]: ['warn', ...options] },
        },
      ],
      'sample.ts',
    ),
  );
  if (settled.kind !== 'defect') return undefined;
  const thrown: unknown = settled.defect;
  return thrown instanceof Error ? thrown.message : String(thrown);
}

export function acceptsOptions(
  name: string,
  rule: YagniRule,
  options: readonly unknown[],
): boolean {
  return optionsError(name, rule, options) === undefined;
}

export function eslintMessages(
  rulesByName: Readonly<Record<string, YagniRule>>,
  code: string,
  filename: string,
  languageOptions: Linter.LanguageOptions = {},
  options: readonly unknown[] = [],
): readonly Linter.LintMessage[] {
  const levels = Object.keys(rulesByName).map((name): [string, Linter.RuleEntry] => [
    `h/${name}`,
    ['error', ...options],
  ]);
  return new Linter().verify(
    code,
    [
      {
        files: ['**/*.ts', '**/*.js'],
        languageOptions,
        plugins: { h: { rules: eslintRulesOf(rulesByName) } },
        rules: Object.fromEntries(levels),
      },
    ],
    filename,
  );
}

export interface ReportedDiagnostic {
  readonly ruleId: string;
  readonly message: string;
  readonly line: number;
  readonly column: number;
  readonly endLine: number | undefined;
  readonly endColumn: number | undefined;
}

export function reportedDiagnostics(
  name: string,
  rule: YagniRule,
  code: string,
  filename: string,
): readonly ReportedDiagnostic[] {
  const messages = new Linter().verify(
    code,
    [
      {
        files: ['**/*.js'],
        plugins: { h: { rules: eslintRulesOf({ [name]: rule }) } },
        rules: { [`h/${name}`]: 'warn' },
      },
    ],
    filename,
  );
  const diagnostics: ReportedDiagnostic[] = [];
  for (const message of messages) {
    if (message.ruleId === null) return panic(new Error(message.message));
    diagnostics.push({
      ruleId: message.ruleId,
      message: message.message,
      line: message.line,
      column: message.column,
      endLine: message.endLine,
      endColumn: message.endColumn,
    });
  }
  return diagnostics;
}
