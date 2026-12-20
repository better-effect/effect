import { ok, err } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { CheckFailed } from '@better-effect/zf-model/internal/errors.ts';
import { deniedOf, NO_DENIED } from '@better-effect/zf-harness-contract/internal/contract.ts';
import type {
  DeniedVariables,
  HarnessFactory,
  HarnessHost,
  HarnessPlugin,
} from '@better-effect/zf-harness-contract/internal/contract.ts';
import type { HarnessTelemetry, OtelTarget } from '@better-effect/zf-harness-contract/otel';
import { HARNESSES } from './harnesses.ts';

export function pluginsOf(
  host: HarnessHost,
  factories: readonly HarnessFactory[] = HARNESSES,
): SyncResult<readonly HarnessPlugin[], CheckFailed> {
  const plugins = factories.map((factory) => factory(host));
  const seen = new Set<string>();
  for (const plugin of plugins) {
    if (seen.has(plugin.id))
      return err(
        new CheckFailed({
          message: `the harness id ${plugin.id} is registered twice`,
          check: 'harness ids are unique',
          fix: `remove one of the factories that build ${plugin.id}`,
        }),
      );
    seen.add(plugin.id);
  }
  return ok(Object.freeze(plugins));
}

export function targetsOf(plugins: readonly HarnessPlugin[]): readonly OtelTarget[] {
  return Object.freeze(plugins.map((plugin) => plugin.telemetry));
}

export function telemetryOf(plugins: readonly HarnessPlugin[]): readonly HarnessTelemetry[] {
  return Object.freeze(plugins.map((plugin) => plugin.usage));
}

export function deniedOfFactories(
  probe: HarnessHost,
  factories: readonly HarnessFactory[] = HARNESSES,
): DeniedVariables {
  return factories.length === 0
    ? NO_DENIED
    : deniedOf(factories.map((factory) => factory(probe).auth.deniedVariables));
}
