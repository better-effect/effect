import { wholeIn } from './cli-config-tuning.ts';

const AGE_KEY = 'backgroundAgeSeconds';

export function backgroundAgeIn(
  section: Record<string, unknown>,
  problems: string[],
): { readonly backgroundAgeSeconds?: number } {
  if (!Object.hasOwn(section, AGE_KEY)) return {};
  const backgroundAgeSeconds = wholeIn(section, AGE_KEY, 0, 1);
  if (backgroundAgeSeconds !== undefined) return { backgroundAgeSeconds };
  problems.push(`heavyQueue.${AGE_KEY}`);
  return {};
}
