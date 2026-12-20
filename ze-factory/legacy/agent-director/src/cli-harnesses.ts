import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ExecError, StateError } from './errors.ts';
import type { DeniedVariables } from './guarded-env.ts';
import type { HarnessFactory, HarnessHost, HarnessPlugin } from './harness/contract.ts';
import { deniedOf } from './harness/contract.ts';
import { HARNESSES, harnessRegistry } from './harness/index.ts';
import type { ProgramLookup } from './host-vocabulary.ts';
import type { Environment, HarnessID } from './model.ts';
import type { Exec, ExecOutput } from './ports.ts';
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

function unreachable(): Op<never, StateError> {
  return op<{ errors: StateError }>('harness-probe')(async (ctx) =>
    Promise.resolve(
      ctx.fail(new StateError({ message: 'the probe host reads nothing', file: '', problems: [] })),
    ),
  );
}

export function deniedOfFactories(factories: readonly HarnessFactory[] = HARNESSES): Probed {
  const calls: string[] = [];
  const touched = (): void => {
    calls.push('host');
  };
  const exec = (): Op<ExecOutput, ExecError> => {
    touched();
    return op<{ errors: ExecError }>('harness-probe-exec')(async (ctx) =>
      Promise.resolve(
        ctx.fail(
          new ExecError({ message: 'the probe host runs nothing', command: [], reason: 'failed' }),
        ),
      ),
    );
  };
  const readText = (): ReturnType<typeof unreachable> => {
    touched();
    return unreachable();
  };
  const probe: HarnessHost = { exec, env: {}, userHome: '', readText, listedModels: () => [] };
  const impure: string[] = [];
  const plugins = factories.map((factory) => {
    const before = calls.length;
    const plugin = factory(probe);
    if (calls.length !== before) impure.push(plugin.id);
    return plugin;
  });
  return {
    denied: deniedOf(plugins.map((plugin) => plugin.auth.deniedVariables)),
    impure,
    ids: plugins.map((plugin) => plugin.id),
  };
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
