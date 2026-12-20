import { HARNESS_TELEMETRY } from './harnesses/index.ts';
import type { Env, UsageSource } from '@better-effect/zf-harness-contract/otel';
import { USAGE_FILES } from './airlocks/usage-files.ts';

export type EventSource = UsageSource;

export function harnessSources(env: Env): readonly EventSource[] {
  return HARNESS_TELEMETRY.flatMap((entry) => entry.sources(env, USAGE_FILES));
}
