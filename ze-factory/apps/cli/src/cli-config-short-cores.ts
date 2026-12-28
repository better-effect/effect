import { isNumber, isRecord, propertyOf } from '@better-effect/kernel/guards';
import type { ShortByCoresConfig } from '@better-effect/zf-model';

const KEY = 'shortByCores';
const FULL_PERCENT = 100;

function boundIn(
  source: Record<string, unknown>,
  key: string,
  accept: (value: number) => boolean,
): number | undefined {
  const found = propertyOf(source, key, isNumber);
  return found !== undefined && Number.isFinite(found) && accept(found) ? found : undefined;
}

function countIn(
  source: Record<string, unknown>,
  key: string,
  problems: string[],
): number | undefined {
  const count = boundIn(source, key, (value) => Number.isInteger(value) && value > 0);
  if (count === undefined && Object.hasOwn(source, key)) problems.push(`heavyQueue.${KEY}.${key}`);
  return count;
}

export function shortByCoresIn(
  section: Record<string, unknown>,
  problems: string[],
): { readonly shortByCores?: ShortByCoresConfig } {
  if (!Object.hasOwn(section, KEY)) return {};
  const found = section[KEY];
  if (!isRecord(found)) {
    problems.push(`heavyQueue.${KEY}`);
    return {};
  }
  const loadPerCore = boundIn(found, 'loadPerCore', (value) => value > 0);
  const minFreeMemoryPercent = boundIn(
    found,
    'minFreeMemoryPercent',
    (value) => value >= 0 && value < FULL_PERCENT,
  );
  if (loadPerCore === undefined) problems.push(`heavyQueue.${KEY}.loadPerCore`);
  if (minFreeMemoryPercent === undefined) problems.push(`heavyQueue.${KEY}.minFreeMemoryPercent`);
  const ownJobLanes = countIn(found, 'ownJobLanes', problems);
  const widthEverySeconds = countIn(found, 'widthEverySeconds', problems);
  return loadPerCore === undefined || minFreeMemoryPercent === undefined
    ? {}
    : {
        shortByCores: {
          loadPerCore,
          minFreeMemoryPercent,
          ...(ownJobLanes === undefined ? {} : { ownJobLanes }),
          ...(widthEverySeconds === undefined ? {} : { widthEverySeconds }),
        },
      };
}
