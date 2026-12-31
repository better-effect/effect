import { wholeIn } from './cli-config-section.ts';

const KEEP_KEY = 'keepPlacesMinutes';

export function keepPlacesIn(
  section: Record<string, unknown>,
  problems: string[],
): { readonly keepPlacesMinutes?: number } {
  if (!Object.hasOwn(section, KEEP_KEY)) return {};
  const keepPlacesMinutes = wholeIn(section, KEEP_KEY, 0, 1);
  if (keepPlacesMinutes !== undefined) return { keepPlacesMinutes };
  problems.push(`heavyQueue.${KEEP_KEY}`);
  return {};
}
