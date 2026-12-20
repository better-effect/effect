import { HARNESS_TELEMETRY } from './harnesses/index.ts';
import type { Env } from './setup-context.ts';
import type { UsageSource } from './usage-source.ts';

export type EventSource = UsageSource;

export function harnessSources(env: Env): readonly EventSource[] {
  return HARNESS_TELEMETRY.flatMap((entry) => entry.sources(env));
}
