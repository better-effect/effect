import { defineRule } from '@oxlint/plugins';
import type { Context, VisitorWithHooks } from '@oxlint/plugins';
import type { YagniRule } from './create-rule.ts';

/** Message id of the notice a removed rule reports once per file. */
export const REMOVED_RULE_MESSAGE_ID = 'removed';

/** What the deprecated stand-in of a removed rule says about its replacement. */
export interface RemovedRuleOptions {
  /** How to configure the replacement, a sentence fragment after `Fix:` (names the replacement and its options). */
  readonly fix: string;
}

/**
 * Builds the deprecated stand-in of a rule that was removed in favour of a rule outside the plugin (a core rule):
 * it reports one `removed` notice per file (at `Program`) and judges nothing else. The replacement has no
 * namespace, so `replacedBy` names it as is.
 *
 * @deprecated Kept for the old rule ids (DL-85, DL-66); remove when no longer needed.
 */
export function removedRule(
  oldName: string,
  replacement: string,
  options: RemovedRuleOptions,
): YagniRule {
  return defineRule({
    meta: {
      type: 'problem',
      deprecated: true,
      // The legacy top-level field is what the host harness and older ESLint read; the object form is not understood everywhere.
      // eslint-disable-next-line @typescript-eslint/no-deprecated
      replacedBy: [replacement],
      schema: [],
      docs: {
        description: `Removed in favour of the core rule ${replacement} (${options.fix}).`,
      },
      messages: {
        [REMOVED_RULE_MESSAGE_ID]: `The rule \`${oldName}\` was removed. Fix: ${options.fix}, and drop \`@better-effect/${oldName}\` from the config`,
      },
    },
    createOnce: (context: Context): VisitorWithHooks => ({
      Program(node): void {
        context.report({ node, messageId: REMOVED_RULE_MESSAGE_ID });
      },
    }),
  });
}
