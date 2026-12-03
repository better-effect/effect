import { eslintCompatPlugin } from '@oxlint/plugins';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import type { YagniRule } from '../../src/kit/create-rule.ts';

/** The rules wrapped the way ESLint loads them, as one plugin, so a test sees what a real host sees. */
function eslintRulesOf(
  rulesByName: Readonly<Record<string, YagniRule>>,
): Record<string, Rule.RuleModule> {
  const plugin = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-options' },
    rules: { ...rulesByName },
  });
  return plugin.rules as unknown as Record<string, Rule.RuleModule>;
}

/**
 * The message of the error ESLint throws while it loads a configuration that gives `rule` these `options`, or
 * `undefined` when it accepts the configuration. Lets a scenario tell a schema rejection from any other throw.
 */
export function optionsError(
  name: string,
  rule: YagniRule,
  options: readonly unknown[],
): string | undefined {
  const eslintRules = eslintRulesOf({ [name]: rule });
  const linter = new Linter();
  try {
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
    );
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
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
  return optionsError(name, rule, options) === undefined;
}

/**
 * Runs ESLint on `code` with every given rule at `error` under the plugin prefix `h`, and returns all messages
 * unfiltered, so a caller can also assert that none of them is fatal. `languageOptions` picks another parser or
 * source type than the ESLint default.
 */
export function eslintMessages(
  rulesByName: Readonly<Record<string, YagniRule>>,
  code: string,
  filename: string,
  languageOptions: Linter.LanguageOptions = {},
): readonly Linter.LintMessage[] {
  const levels = Object.keys(rulesByName).map((name): [string, 'error'] => [`h/${name}`, 'error']);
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
