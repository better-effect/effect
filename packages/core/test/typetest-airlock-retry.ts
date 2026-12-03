/*
# core/airlock-retry (type scenarios)

Source: #740 (owner decision Q89.3, DL-169 amending DL-54; D-H7-01). Compiled by the package typecheck; nothing here runs. Runtime scenarios: test/airlock-retry.spec.ts.

```gherkin
@core @airlock @DL-169 @DL-54
Feature: core/airlock-retry (types)
  As an author
  I want the airlock to take the retry options of retry() with the failure typed
  so that a wrong option is a compile error and no failure disappears from the error type.

  Scenario: every option form keeps the whole failure type
    Given classify returns ConnectionLost | QueryFailed
    Then the airlock of each form has the error type ConnectionLost | QueryFailed: classify alone, retryOnError false, a predicate, a tag, a predicate that returns a thenable, times with delay, times with policy
    And inside the predicate and the policy the failure is typed ConnectionLost | QueryFailed and attempt is a number

  Scenario: a policy of the shape of schedule's Policy fits
    Given a function whose parameter reads attempt, elapsed, startedAt, error, value and random()
    Then it is accepted as policy

  Scenario: old and wrong options are compile errors
    Then transient, retry false, a retry object, retryOnError true, an unknown tag, a predicate of another type, a text for times, a policy that returns a text, and delay together with a policy are errors
    And TransientClass, AirlockRetry, TransientAirlockOptions and NoRetryAirlockOptions cannot be imported

  Scenario: the option types build on AirlockBaseOptions
    Then AirlockOptions is assignable to AirlockBaseOptions, a NamedError class is a FailureClass and isTransient takes unknown and returns a boolean
```

Unit tests are generated from this BDD description.
*/
import { airlock } from '../src/airlock.ts';
import type {
  Airlock,
  AirlockBaseOptions,
  AirlockOptions,
  // @ts-expect-error the type was removed
  AirlockRetry,
  FailureClass,
  isTransient,
  // @ts-expect-error the type was removed
  NoRetryAirlockOptions,
  // @ts-expect-error the type was removed
  TransientAirlockOptions,
  // @ts-expect-error the type was removed
  TransientClass,
} from '../src/airlock.ts';
import { NamedError } from '../src/named-error.ts';
import { expectAssignable, expectEqual, expectType, typeOnly } from './support/expect-type.ts';

class ConnectionLost extends NamedError('ConnectionLost')<{ cause: unknown }> {
  readonly transient = true as const;
}
class QueryFailed extends NamedError('QueryFailed')<{ cause: unknown }> {}

type Failure = ConnectionLost | QueryFailed;

/** The shape of the record and the policy of `@better-effect/schedule`, declared here: core does not import it. */
interface ScheduleInfo<E> {
  readonly attempt: number;
  readonly elapsed: number;
  readonly startedAt: number;
  readonly error?: E;
  readonly value?: unknown;
  random(): number;
}
type SchedulePolicy<E> = (info: ScheduleInfo<E>) => number | undefined;

/** Every name an import of a removed type would bind. */
export type Removed = readonly [
  AirlockRetry,
  NoRetryAirlockOptions,
  TransientAirlockOptions,
  TransientClass,
];

const classify = (thrown: unknown): Failure => new QueryFailed({ cause: thrown });
const scheduled: SchedulePolicy<Failure> = (info) =>
  info.error === undefined
    ? undefined
    : info.attempt + info.elapsed + info.startedAt + info.random();
const thenable: PromiseLike<boolean> = Promise.resolve(true);

typeOnly(() => {
  expectType<Airlock<Failure>>()(airlock({ classify }));
  expectType<Airlock<Failure>>()(airlock({ classify, retryOnError: false }));
  expectType<Airlock<Failure>>()(
    airlock({
      classify,
      retryOnError: (failure) => {
        expectEqual<typeof failure, Failure>();
        return failure.name === 'QueryFailed';
      },
    }),
  );
  expectType<Airlock<Failure>>()(airlock({ classify, retryOnError: 'QueryFailed' }));
  expectType<Airlock<Failure>>()(airlock({ classify, retryOnError: () => thenable }));
  expectType<Airlock<Failure>>()(airlock({ classify, times: 2, delay: 5 }));
  expectType<Airlock<Failure>>()(
    airlock({
      classify,
      times: 2,
      policy: (info) => {
        expectEqual<typeof info.error, Failure>();
        expectEqual<typeof info.attempt, number>();
        return info.attempt;
      },
    }),
  );
  expectType<Airlock<Failure>>()(airlock({ classify, policy: scheduled }));

  // @ts-expect-error transient classes are no option any more
  airlock({ classify, transient: [ConnectionLost] });
  // @ts-expect-error retry is not an option
  airlock({ classify, retry: false });
  // @ts-expect-error retry is not an option
  airlock({ classify, retry: { times: 1 } });
  // @ts-expect-error retryOnError only takes false as a boolean
  airlock({ classify, retryOnError: true });
  // @ts-expect-error the tag names no failure of classify
  airlock({ classify, retryOnError: 'Nope' });
  // @ts-expect-error the predicate takes another type
  airlock({ classify, retryOnError: (failure: number) => failure > 0 });
  // @ts-expect-error times is a number
  airlock({ classify, times: '3' });
  // @ts-expect-error a policy returns milliseconds or undefined
  airlock({ classify, policy: () => 'soon' });
  // @ts-expect-error delay and policy exclude each other
  airlock({ classify, delay: 5, policy: () => 1 });
  // @ts-expect-error delay and policy exclude each other
  airlock({ classify, delay: 5, policy: scheduled });

  expectAssignable<AirlockBaseOptions<Failure>, AirlockOptions<Failure>>();
  expectAssignable<FailureClass, typeof QueryFailed>();
  expectEqual<typeof isTransient, (failure: unknown) => boolean>();
});
