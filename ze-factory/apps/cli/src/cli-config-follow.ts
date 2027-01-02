import { wholeIn } from './cli-config-tuning.ts';

export function followWindowIn(
  section: unknown,
  problems: string[],
): { readonly followWindowSeconds?: number } {
  const found = wholeIn(section, 'followWindowSeconds', 0, 0);
  if (found === undefined) {
    problems.push('heavyQueue.followWindowSeconds');
    return {};
  }
  return found === 0 ? {} : { followWindowSeconds: found };
}
