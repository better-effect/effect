import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ExecError } from '../../../agent-director/src/errors.ts';
import type { HarnessHost } from '../../../agent-director/src/harness/contract.ts';
import type { ExecOutput } from '../../../agent-director/src/ports.ts';
import { valueOp } from '../../../agent-director/src/try-op.ts';
import type { StateError } from '../../../agent-director/src/errors.ts';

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
