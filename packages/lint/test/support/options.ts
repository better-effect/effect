import { eslintCompatPlugin } from '@oxlint/plugins';
import { Linter } from 'eslint';
import type { Rule } from 'eslint';
import type { YagniRule } from '../../src/kit/create-rule.ts';

/**
 * True when ESLint accepts `options` for `rule` (validated against the rule's `meta.schema`) and false when the
 * configuration is rejected with an error. Used by the option-validation scenarios of the rule specs.
 */
export function acceptsOptions(
  name: string,
  rule: YagniRule,
  options: readonly unknown[],
): boolean {
  const plugin = eslintCompatPlugin({
    meta: { name: 'better-effect-lint-options' },
    rules: { [name]: rule },
  });
  const eslintRule = plugin.rules[name] as unknown as Rule.RuleModule;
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
