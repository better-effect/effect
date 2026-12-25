import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ExecError, valueOp } from '@better-effect/zf-model';
import type { HarnessHost } from '../contract.ts';
import type { ExecOutput } from '@better-effect/zf-ports';
import type { StateError } from '@better-effect/zf-model';

function noExec(): Op<ExecOutput, ExecError> {
  return op<{ errors: ExecError }>('probe-exec')(async (ctx) =>
    Promise.resolve(
      ctx.fail(new ExecError({ message: 'no command runs', command: [], reason: 'failed' })),
    ),
  );
}

function noFile(): Op<string | undefined, StateError> {
  return valueOp<string | undefined>(undefined);
}

export function probeHost(over: Partial<HarnessHost> = {}): HarnessHost {
  return {
    exec: noExec,
    env: {},
    userHome: '/home/probe',
    readText: noFile,
    listedModels: () => [],
    ...over,
  };
}
