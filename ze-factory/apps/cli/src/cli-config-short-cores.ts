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
  const ownJobLanes = boundIn(
    found,
    'ownJobLanes',
    (value) => Number.isInteger(value) && value > 0,
  );
  if (ownJobLanes === undefined && Object.hasOwn(found, 'ownJobLanes')) {
    problems.push(`heavyQueue.${KEY}.ownJobLanes`);
  }
  return loadPerCore === undefined || minFreeMemoryPercent === undefined
    ? {}
    : {
        shortByCores: {
          loadPerCore,
          minFreeMemoryPercent,
          ...(ownJobLanes === undefined ? {} : { ownJobLanes }),
        },
      };
}
