import { isRecord } from '@better-effect/kernel/guards';
import { DEFAULT_START_CHECKS } from '@better-effect/zf-model';
import type { StartChecksConfig } from '@better-effect/zf-model';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'startChecks';
const NO_CEILING = Number.MAX_SAFE_INTEGER;

function sectionOf(source: Record<string, unknown>, problems: string[]): StartChecksConfig {
  const whole = (key: keyof StartChecksConfig, min: number): number => {
    const found = wholeIn(source, key, DEFAULT_START_CHECKS[key], NO_CEILING, min);
    if (found === undefined) problems.push(`${KEY}.${key}`);
    return found ?? DEFAULT_START_CHECKS[key];
  };
  return {
    limitSeconds: whole('limitSeconds', 1),
    fetchSeconds: whole('fetchSeconds', 1),
    telemetrySeconds: whole('telemetrySeconds', 1),
    retries: whole('retries', 0),
  };
}

export function startChecksIn(
  root: unknown,
  problems: string[],
): { readonly startChecks?: StartChecksConfig } {
  if (!isRecord(root) || !Object.hasOwn(root, KEY)) return {};
  const section = root[KEY];
  if (!isRecord(section)) {
    problems.push(KEY);
    return {};
  }
  return { startChecks: sectionOf(section, problems) };
}
