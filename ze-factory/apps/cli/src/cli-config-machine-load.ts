import { isNumber, propertyOf } from '@better-effect/kernel/guards';

const KEY = 'machineLoadPerCore';

export function boundIn(
  section: Record<string, unknown>,
  key: string,
  most: number = Infinity,
): number | undefined {
  const found = propertyOf(section, key, isNumber);
  return found !== undefined && Number.isFinite(found) && found >= 0 && found <= most
    ? found
    : undefined;
}

export function machineLoadIn(
  section: Record<string, unknown>,
  problems: string[],
): { readonly machineLoadPerCore?: number } {
  if (!Object.hasOwn(section, KEY)) return {};
  const machineLoadPerCore = boundIn(section, KEY);
  if (machineLoadPerCore !== undefined) return { machineLoadPerCore };
  problems.push(`heavyQueue.${KEY}`);
  return {};
}
