import type { Op } from '@better-effect/core';
import type {
  Policy as CorePolicy,
  PolicyInfo as CorePolicyInfo,
  RetryOnError as CoreRetryOnError,
} from '@better-effect/core';
import type {
  Policy as KernelPolicy,
  PolicyInfo as KernelPolicyInfo,
  RetryOnError as KernelRetryOnError,
} from '@better-effect/kernel';
import { retry } from '../src/retry.ts';
import { expectEqual, typeOnly } from './support/expect-type.ts';

interface Failure {
  readonly name: 'Failure';
}

declare const work: Op<void, Failure>;
const thenable: PromiseLike<boolean> = Promise.resolve(true);

expectEqual<CorePolicy, KernelPolicy>();
expectEqual<CorePolicyInfo, KernelPolicyInfo>();
expectEqual<CoreRetryOnError<Failure>, KernelRetryOnError<Failure>>();

typeOnly(() => {
  retry(work, { times: 2, retryOnError: () => thenable });
  // @ts-expect-error -- false is not a retry option
  retry(work, { times: 2, retryOnError: false });
});
