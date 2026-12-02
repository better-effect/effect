import { eslintCompatPlugin } from '@oxlint/plugins';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import type { YagniRule } from '../../src/kit/create-rule.ts';

/** The rule wrapped the way ESLint loads it, so a test sees what a real host sees. */
function eslintRuleOf(name: string, rule: YagniRule): Rule.RuleModule {
  const plugin = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-options' },
    rules: { [name]: rule },
  });
  return plugin.rules[name] as unknown as Rule.RuleModule;
}

/**
 * True when ESLint accepts `options` for `rule` (validated against the rule's `meta.schema`) and false when the
 * configuration is rejected with an error. Used by the option-validation scenarios of the rule specs.
 */
export function acceptsOptions(
  name: string,
  rule: YagniRule,
  options: readonly unknown[],
): boolean {
  const eslintRule = eslintRuleOf(name, rule);
  const linter = new Linter();
  try {
    linter.verify(
      '',
      [
        {
          files: ['**/*.ts'],
          plugins: { h: { rules: { [name]: eslintRule } } },
          rules: { [`h/${name}`]: ['warn', ...options] },
        },
      ],
      'sample.ts',
    );
    return true;
  } catch {
    return false;
  }
}

/** One diagnostic of a real ESLint run, with the text a user reads and the span it covers. */
export interface ReportedDiagnostic {
  readonly ruleId: string;
  readonly message: string;
  readonly line: number;
  readonly column: number;
  readonly endLine: number | undefined;
  readonly endColumn: number | undefined;
}

/**
 * Runs `rule` through ESLint on `code` (a JavaScript file named `filename`, default parser) and returns every
 * diagnostic with its final text and span. Throws when ESLint reports a diagnostic without a rule (a parse
 * error, or no config entry for the file), so an empty result always means "linted and not reported".
 */
export function reportedDiagnostics(
  name: string,
  rule: YagniRule,
  code: string,
  filename: string,
): readonly ReportedDiagnostic[] {
  const eslintRule = eslintRuleOf(name, rule);
  const messages = new Linter().verify(
    code,
    [
      {
        files: ['**/*.js'],
        plugins: { h: { rules: { [name]: eslintRule } } },
        rules: { [`h/${name}`]: 'warn' },
      },
    ],
    filename,
  );
  const diagnostics: ReportedDiagnostic[] = [];
  for (const message of messages) {
    if (message.ruleId === null) throw new Error(message.message);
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
