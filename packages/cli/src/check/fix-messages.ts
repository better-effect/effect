import { checkFixMessages } from '@better-effect/lint';
import type { FixMessagePlugin } from '@better-effect/lint';
import { loadDefaultPlugin } from '../codemod.ts';
import type { CheckFinding } from '../types.ts';

/** DL-49: every rule message of the plugin has a non-empty "Fix:" part; one finding per message that has none (the file is the rule name). */
export async function fixMessageFindings(
  plugin?: FixMessagePlugin,
): Promise<readonly CheckFinding[]> {
  const found = checkFixMessages(plugin ?? (await loadDefaultPlugin()));
  return found.map((entry) => ({
    rule: entry.id,
    file: entry.rule,
    message: `Message ${entry.messageId} of rule ${entry.rule} has no "Fix:" part: "${entry.message}". Add "Fix: <what to type>" to the message text.`,
  }));
}
