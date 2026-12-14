import type {
  Op,
  Policy as CorePolicy,
  PolicyInfo as CorePolicyInfo,
  RetryDelay as CoreRetryDelay,
  RetryOnError as CoreRetryOnError,
} from '@better-effect/core';
import type {
  Policy as SchedulePolicy,
  PolicyInfo as SchedulePolicyInfo,
  RetryDelay as ScheduleRetryDelay,
  RetryOnError as ScheduleRetryOnError,
} from '../src/index.ts';
import { retry } from '../src/retry.ts';
import { expectEqual, typeOnly } from './support/expect-type.ts';

interface Failure {
  readonly name: 'Failure';
}

declare const work: Op<void, Failure>;
const thenable: PromiseLike<boolean> = Promise.resolve(true);

expectEqual<CorePolicy, SchedulePolicy>();
expectEqual<CorePolicyInfo, SchedulePolicyInfo>();
expectEqual<CoreRetryDelay<Failure>, ScheduleRetryDelay<Failure>>();
expectEqual<CoreRetryOnError<Failure>, ScheduleRetryOnError<Failure>>();

typeOnly(() => {
  retry(work, { times: 2, retryOnError: () => thenable });
  // @ts-expect-error -- false is not a retry option
  retry(work, { times: 2, retryOnError: false });
});
