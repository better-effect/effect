import { airlock } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ExecError } from '@better-effect/zf-model';
import type { ExecInput } from '@better-effect/zf-ports';
import { failureOf } from '../exec-failures.ts';

export function workerCall<A>(
  input: ExecInput,
  call: (signal: AbortSignal) => Promise<A>,
): Op<A, ExecError> {
  return airlock<ExecError>({
    classify: (thrown) => failureOf(input, thrown),
    retryOnError: false,
  })(call);
}
