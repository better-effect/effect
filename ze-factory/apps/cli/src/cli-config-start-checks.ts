import { DEFAULT_START_CHECKS } from '@better-effect/zf-model';
import type { StartChecksConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'startChecks';

function sectionOf(source: Record<string, unknown>, problems: string[]): StartChecksConfig {
  const whole = (key: keyof StartChecksConfig, min: number): number => {
    const fallback = DEFAULT_START_CHECKS[key] ?? min;
    const found = wholeIn(source, key, fallback, min);
    if (found === undefined) problems.push(`${KEY}.${key}`);
    return found ?? fallback;
  };
  return {
    limitSeconds: whole('limitSeconds', 1),
    fetchSeconds: whole('fetchSeconds', 1),
    telemetrySeconds: whole('telemetrySeconds', 1),
    retries: whole('retries', 0),
    rateLimitMinutes: whole('rateLimitMinutes', 0),
  };
}

export function startChecksIn(
  root: unknown,
  problems: string[],
): { readonly startChecks?: StartChecksConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  return section === undefined ? {} : { startChecks: sectionOf(section, problems) };
}
