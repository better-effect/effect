import { defineRule } from "@oxlint/plugins";
import type { Context, VisitorWithHooks } from "@oxlint/plugins";
import type { YagniRule } from "./create-rule.ts";

/** Message id of the notice an alias reports once per file. */
export const RENAMED_RULE_MESSAGE_ID = "renamedRule";

/**
 * Builds the deprecated alias of a renamed rule: it reports one `renamedRule` notice per file (at `Program`) and
 * then runs the visitor of the new rule, so findings and options stay the same.
 *
 * @deprecated Kept for the old rule ids (DL-95, DL-66); remove when no longer needed.
 */
export function aliasRule(
  oldName: string,
  newName: string,
  plugin: string,
  target: YagniRule,
): YagniRule {
  if (!("createOnce" in target))
    throw new Error(`aliasRule: ${newName} has no createOnce`);
  const { createOnce } = target;
  return defineRule({
    meta: {
      ...target.meta,
      deprecated: true,
      // eslint-disable-next-line @typescript-eslint/no-deprecated -- the flat `replacedBy` list is what hosts read
      replacedBy: [`${plugin}/${newName}`],
      messages: {
        ...target.meta?.messages,
        [RENAMED_RULE_MESSAGE_ID]:
          "`{{oldName}}` is now `{{newName}}`; rename the entry in your config.",
      },
    },
    createOnce: (context: Context): VisitorWithHooks => {
      const inner = createOnce(context);
      let skipped = false;
      const wrapped: Record<string, unknown> = {
        before(): boolean | undefined {
          const result = inner.before?.();
          skipped = result === false;
          return true;
        },
      };
      for (const [key, handler] of Object.entries(inner)) {
        if (
          key === "before" ||
          key === "after" ||
          typeof handler !== "function"
        )
          continue;
        wrapped[key] = (...args: unknown[]): unknown => {
          if (key === "Program") {
            context.report({
              node: args[0] as never,
              messageId: RENAMED_RULE_MESSAGE_ID,
              data: { oldName, newName },
            });
          }
          return skipped
            ? undefined
            : (handler as (...a: unknown[]) => unknown)(...args);
        };
      }
      if (typeof wrapped["Program"] !== "function") {
        wrapped["Program"] = (node: unknown): void => {
          context.report({
            node: node as never,
            messageId: RENAMED_RULE_MESSAGE_ID,
            data: { oldName, newName },
          });
        };
      }
      wrapped["after"] = (): void => {
        if (!skipped) inner.after?.();
      };
      return wrapped as VisitorWithHooks;
    },
  });
}
