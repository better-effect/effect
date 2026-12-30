import { checkFixMessages } from '@better-effect/lint/internal';
import type { FixMessagePlugin } from '@better-effect/lint';
import { loadDefaultPlugin } from '../codemod.ts';
import type { CheckFinding } from '../types.ts';

export async function fixMessageFindings(
  plugin?: FixMessagePlugin,
): Promise<readonly CheckFinding[]> {
  const loaded = plugin ?? (await loadDefaultPlugin());
  const rules: Record<string, FixMessagePlugin['rules'][string]> = {};
  for (const [name, rule] of Object.entries(loaded.rules ?? {})) {
    if (typeof rule !== 'function') rules[name] = rule;
  }
  const found = checkFixMessages({ rules });
  return found.map((entry) => ({
    rule: entry.id,
    file: entry.rule,
    message: `Message ${entry.messageID} of rule ${entry.rule} has no "Fix:" part: "${entry.message}". Add "Fix: <what to type>" to the message text.`,
  }));
}
