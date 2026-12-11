import { airlock } from '../src/airlock.ts';
import type { Policy, PolicyInfo, RetryDelay, RetryOnError } from '../src/index.ts';
import { expectEqual, typeOnly } from './support/expect-type.ts';

interface Failure {
  readonly name: 'Failure';
}

interface ExpectedPolicyInfo {
  readonly attempt: number;
  readonly elapsed: number;
  readonly startedAt: number;
  readonly error?: Failure;
  readonly value?: string;
  readonly random: () => number;
}

const classify = (): Failure => ({ name: 'Failure' });
const thenable: PromiseLike<boolean> = Promise.resolve(true);

typeOnly(() => {
  const name: RetryOnError<Failure> = 'Failure';
  const names: RetryOnError<Failure> = ['Failure'];
  const predicate: RetryOnError<Failure> = (error: Failure) => {
    expectEqual<typeof error, Failure>();
    return error.name.length > 0;
  };
  const promised: RetryOnError<Failure> = () => thenable;
  const noDelay: RetryDelay<Failure> = {};
  const delay: RetryDelay<Failure> = { delay: 4 };
  const policy: RetryDelay<Failure> = { policy: () => undefined };
  // @ts-expect-error -- delay and policy are exclusive
  const both: RetryDelay<Failure> = { delay: 4, policy: () => undefined };
  const run: Policy<Failure, string> = (info: ExpectedPolicyInfo) => {
    expectEqual<Policy<Failure, string>, (info: ExpectedPolicyInfo) => number | undefined>();
    expectEqual<typeof info.error, Failure | undefined>();
    expectEqual<typeof info.value, string | undefined>();
    expectEqual<ReturnType<typeof info.random>, number>();
    return info.attempt;
  };
  const minimal: PolicyInfo<Failure, string> = {
    attempt: 1,
    elapsed: 2,
    startedAt: 3,
    random: () => 0.5,
  };
  // @ts-expect-error -- true is not a failure name or predicate
  const trueChoice: RetryOnError<Failure> = true;
  // @ts-expect-error -- false is only an airlock option
  const falseChoice: RetryOnError<Failure> = false;
  // @ts-expect-error -- Unknown is not a failure name
  const unknownName: RetryOnError<Failure> = 'Unknown';
  const configured = airlock({
    classify,
    times: 2,
    policy: (info) => {
      expectEqual<NonNullable<typeof info.error>, Failure>();
      return info.attempt;
    },
  });
  expectEqual<typeof name, RetryOnError<Failure>>();
  expectEqual<typeof names, RetryOnError<Failure>>();
  expectEqual<typeof predicate, RetryOnError<Failure>>();
  expectEqual<typeof promised, RetryOnError<Failure>>();
  expectEqual<typeof noDelay, RetryDelay<Failure>>();
  expectEqual<typeof delay, RetryDelay<Failure>>();
  expectEqual<typeof policy, RetryDelay<Failure>>();
  expectEqual<typeof run, Policy<Failure, string>>();
  expectEqual<typeof minimal, PolicyInfo<Failure, string>>();
  expectEqual<typeof trueChoice, RetryOnError<Failure>>();
  expectEqual<typeof falseChoice, RetryOnError<Failure>>();
  expectEqual<typeof unknownName, RetryOnError<Failure>>();
  expectEqual<typeof configured, typeof configured>();
  expectEqual<typeof both, RetryDelay<Failure>>();
  return JSON.stringify([
    name,
    names,
    predicate,
    promised,
    noDelay,
    delay,
    policy,
    run,
    minimal,
    trueChoice,
    falseChoice,
    unknownName,
    configured,
    both,
  ]);
});
