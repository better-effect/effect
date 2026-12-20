import type { HarnessID } from '@better-effect/zf-model/internal/model.ts';
import type {
  HarnessFactory,
  HarnessHost,
  HarnessPlugin,
} from '@better-effect/zf-harness-contract/internal/contract.ts';
import { HARNESSES } from '@better-effect/zf-registry';

export function harnessRegistry(
  host: HarnessHost,
  factories: readonly HarnessFactory[] = HARNESSES,
): readonly HarnessPlugin[] {
  return factories.map((factory) => factory(host));
}

export function harnessOf(
  registry: readonly HarnessPlugin[],
  id: HarnessID,
): HarnessPlugin | undefined {
  return registry.find((plugin) => plugin.id === id);
}

export function registeredIDs(registry: readonly HarnessPlugin[]): readonly HarnessID[] {
  return registry.map((plugin) => plugin.id);
}

export { HARNESSES };
