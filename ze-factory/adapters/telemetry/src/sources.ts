import type { Env, HarnessTelemetry, UsageSource } from '@better-effect/zf-harness-contract/otel';
import { USAGE_FILES } from './airlocks/usage-files.ts';

export type EventSource = UsageSource;

export function harnessSources(
  entries: readonly HarnessTelemetry[],
  env: Env,
): readonly EventSource[] {
  return entries.flatMap((entry) => entry.sources(env, USAGE_FILES));
}
