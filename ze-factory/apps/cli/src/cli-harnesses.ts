import { err, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { probeHost } from '@better-effect/zf-registry';
import { UsageError } from '@better-effect/zf-model/internal/errors.ts';
import type { DeniedVariables } from '@better-effect/zf-model/internal/guarded-env.ts';
import type {
  HarnessFactory,
  HarnessHost,
  HarnessPlugin,
} from '@better-effect/zf-harness-contract/internal/contract.ts';
import { deniedOf } from '@better-effect/zf-harness-contract/internal/contract.ts';
import { HARNESSES, harnessRegistry } from './harnesses.ts';
import type { ProgramLookup } from '@better-effect/zf-session-host-contract/internal/host-vocabulary.ts';
import type { Environment, HarnessID } from '@better-effect/zf-model/internal/model.ts';
import type { Exec } from '@better-effect/zf-ports/internal/exec.ts';
import type { HarnessNotice } from './summary.ts';

export interface HarnessSource {
  readonly exec: Exec;
  readonly env: Environment;
  readonly userHome: string;
  readonly readText: HarnessHost['readText'];
}
export interface Probed {
  readonly denied: DeniedVariables;
  readonly impure: readonly string[];
  readonly ids: readonly HarnessID[];
}

export function hostOf(source: HarnessSource, listedIDs: readonly string[]): HarnessHost {
  return {
    exec: source.exec,
    env: source.env,
    userHome: source.userHome,
    readText: source.readText,
    listedModels: (pattern) => listedIDs.filter((id) => pattern.test(id)),
  };
}

export function pluginsOf(
  source: HarnessSource,
  listedIDs: readonly string[],
  factories: readonly HarnessFactory[] = HARNESSES,
): readonly HarnessPlugin[] {
  return harnessRegistry(hostOf(source, listedIDs), factories);
}

export function deniedOfFactories(factories: readonly HarnessFactory[] = HARNESSES): Probed {
  let touches = 0;
  const probe = probeHost({}, '', () => {
    touches += 1;
  });
  const impure: string[] = [];
  const plugins = factories.map((factory) => {
    const before = touches;
    const plugin = factory(probe);
    if (touches !== before) impure.push(plugin.id);
    return plugin;
  });
  return {
    denied: deniedOf(plugins.map((plugin) => plugin.auth.deniedVariables)),
    impure,
    ids: plugins.map((plugin) => plugin.id),
  };
}

export function selectFactories(
  factories: readonly HarnessFactory[],
  wanted: readonly HarnessID[] | undefined,
): SyncResult<readonly HarnessFactory[], UsageError> {
  if (wanted === undefined) return ok(factories);
  const { ids } = deniedOfFactories(factories);
  const unknown = wanted.find((id) => !ids.includes(id));
  if (unknown !== undefined) {
    return err(new UsageError({ message: `harnesses names ${unknown}, which is not registered` }));
  }
  return ok(
    wanted.flatMap((id) => {
      const factory = factories[ids.indexOf(id)];
      return factory === undefined ? [] : [factory];
    }),
  );
}

export function noticesOf(plugins: readonly HarnessPlugin[]): readonly HarnessNotice[] {
  return plugins.flatMap((plugin) =>
    plugin.session.startNotice === undefined
      ? []
      : [{ id: plugin.id, text: plugin.session.startNotice }],
  );
}

export function programLookup(ids: readonly HarnessID[]): ProgramLookup {
  return (program) => ids.find((id) => id === program);
}
