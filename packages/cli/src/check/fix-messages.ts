import { checkFixMessages } from '@better-effect/lint';
import type { FixMessagePlugin } from '@better-effect/lint';
import { loadDefaultPlugin } from '../codemod.ts';
import type { CheckFinding } from '../types.ts';

/** DL-49: every rule message of the plugin has a non-empty "Fix:" part; one finding per message that has none (the file is the rule name). */
export async function fixMessageFindings(
  plugin?: FixMessagePlugin,
): Promise<readonly CheckFinding[]> {
  const loaded = plugin ?? (await loadDefaultPlugin());
  // legacy function-style rules have no `meta.messages`; keep only the module-style ones
  const rules: Record<string, FixMessagePlugin['rules'][string]> = {};
  for (const [name, rule] of Object.entries(loaded.rules ?? {})) {
    if (typeof rule !== 'function') rules[name] = rule;
  }
  const found = checkFixMessages({ rules });
  return found.map((entry) => ({
    rule: entry.id,
    file: entry.rule,
    message: `Message ${entry.messageId} of rule ${entry.rule} has no "Fix:" part: "${entry.message}". Add "Fix: <what to type>" to the message text.`,
  }));
}
