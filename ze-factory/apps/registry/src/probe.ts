import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ExecError, StateError } from '@better-effect/zf-model/internal/errors.ts';
import type { HarnessHost } from '@better-effect/zf-harness-contract/internal/contract.ts';

type ProbeExec = HarnessHost['exec'];
type ProbeOutput = ReturnType<ProbeExec> extends Op<infer Output, ExecError> ? Output : never;

function ignored(): void {
  return undefined;
}

export function probeHost(
  env: HarnessHost['env'] = {},
  userHome = '',
  onTouch: () => void = ignored,
): HarnessHost {
  const exec = (): Op<ProbeOutput, ExecError> => {
    onTouch();
    return op<{ errors: ExecError }>('harness-probe-exec')(async (ctx) =>
      Promise.resolve(
        ctx.fail(
          new ExecError({ message: 'the probe host runs nothing', command: [], reason: 'failed' }),
        ),
      ),
    );
  };
  const readText = (): Op<string | undefined, StateError> => {
    onTouch();
    return op<{ errors: StateError }>('harness-probe')(async (ctx) =>
      Promise.resolve(
        ctx.fail(
          new StateError({ message: 'the probe host reads nothing', file: '', problems: [] }),
        ),
      ),
    );
  };
  return { exec, env, userHome, readText, listedModels: () => [] };
}
