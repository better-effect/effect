import { causeOf, panic } from '@better-effect/kernel';
import type { HarnessPlugin } from '@better-effect/zf-harness-contract/internal/contract.ts';
import type { HarnessTelemetry, OtelTarget } from '@better-effect/zf-harness-contract/otel';
import { probeHost } from './probe.ts';
import { pluginsOf, targetsOf, telemetryOf } from './registry.ts';

function probed(): readonly HarnessPlugin[] {
  const found = pluginsOf(probeHost());
  return found.kind === 'ok' ? found.value : panic(causeOf(found));
}

export const OTEL_PLUGINS: readonly HarnessPlugin[] = Object.freeze(probed());
export const OTEL_TARGETS: readonly OtelTarget[] = Object.freeze(targetsOf(OTEL_PLUGINS));
export const OTEL_ENTRIES: readonly HarnessTelemetry[] = Object.freeze(telemetryOf(OTEL_PLUGINS));
