import { isRecord } from '@better-effect/kernel/guards';
import { DEFAULT_CPU_TARGET } from '@better-effect/zf-model';
import type { CpuTargetConfig } from '@better-effect/zf-model';
import { boundIn } from './cli-config-machine-load.ts';
import { wholeIn } from './cli-config-section.ts';

const KEY = 'cpuTarget';
const FULL_PERCENT = 100;
const MOST_LANES = 256;
const MOST_BAND = 0.5;

type Numbers = Omit<CpuTargetConfig, 'maxLanes'>;

function targetOf(found: Record<string, unknown>, problems: string[]): CpuTargetConfig {
  const kept = (key: keyof Numbers, read: (fallback: number) => number | undefined): number => {
    const fallback = DEFAULT_CPU_TARGET[key];
    const value = Object.hasOwn(found, key) ? read(fallback) : fallback;
    if (value === undefined) problems.push(`heavyQueue.${KEY}.${key}`);
    return value ?? fallback;
  };
  const above = (key: keyof Numbers, most: number) => (): number | undefined => {
    const value = boundIn(found, key, most);
    return value === 0 ? undefined : value;
  };
  const whole =
    (key: keyof Numbers) =>
    (fallback: number): number | undefined =>
      wholeIn(found, key, fallback, 1);
  const maxLanes = wholeIn(found, 'maxLanes', 0, 1);
  if (maxLanes === undefined || maxLanes > MOST_LANES) problems.push(`heavyQueue.${KEY}.maxLanes`);
  return {
    busyShare: kept('busyShare', above('busyShare', 1)),
    band: kept('band', () => boundIn(found, 'band', MOST_BAND)),
    everySeconds: kept('everySeconds', whole('everySeconds')),
    minFreeMemoryPercent: kept('minFreeMemoryPercent', () =>
      boundIn(found, 'minFreeMemoryPercent', FULL_PERCENT - 1),
    ),
    eventEverySeconds: kept('eventEverySeconds', whole('eventEverySeconds')),
    ...(maxLanes === undefined || maxLanes === 0 ? {} : { maxLanes }),
  };
}

export function cpuTargetIn(
  section: Record<string, unknown>,
  problems: string[],
): { readonly cpuTarget?: CpuTargetConfig } {
  const found = section[KEY];
  if (isRecord(found)) return { cpuTarget: targetOf(found, problems) };
  if (Object.hasOwn(section, KEY)) problems.push(`heavyQueue.${KEY}`);
  return {};
}
