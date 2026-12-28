import { DEFAULT_PR_LINES } from '@better-effect/zf-model';
import type { PrLinesConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'prLines';

export function prLinesIn(root: unknown, problems: string[]): { readonly prLines?: PrLinesConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const everyMinutes = wholeIn(section, 'everyMinutes', DEFAULT_PR_LINES.everyMinutes, 0);
  if (everyMinutes === undefined) problems.push(`${KEY}.everyMinutes`);
  return { prLines: { everyMinutes: everyMinutes ?? DEFAULT_PR_LINES.everyMinutes } };
}
