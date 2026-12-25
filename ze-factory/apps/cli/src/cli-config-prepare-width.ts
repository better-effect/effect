import { wholeIn } from './cli-config-tuning.ts';

export function prepareWidthIn(
  section: unknown,
  problems: string[],
): { readonly prepareWidth?: number } {
  const found = wholeIn(section, 'prepareWidth', 0, 0);
  if (found === undefined) {
    problems.push('heavyQueue.prepareWidth');
    return {};
  }
  return found === 0 ? {} : { prepareWidth: found };
}
