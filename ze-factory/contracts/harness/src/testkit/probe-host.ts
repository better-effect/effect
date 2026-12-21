import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model/internal/errors.ts';
import type { HarnessHost } from '../contract.ts';
import type { ExecOutput } from '@better-effect/zf-ports/internal/exec.ts';
import { valueOp } from '@better-effect/zf-model/internal/try-op.ts';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';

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
