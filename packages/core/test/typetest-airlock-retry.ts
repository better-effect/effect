/*
# core/airlock-retry (type scenarios)

Source: T-1107 (DL-54, D-H7-01). Compiled by the package typecheck; nothing here runs. Runtime scenarios: test/airlock-retry.spec.ts.

```gherkin
@core @airlock @DL-54
Feature: core/airlock-retry (types)
  As an author
  I want the compiler to know which failures an airlock retries
  so that retried classes leave the error type and only safe classes can be listed.

  Scenario: a transient list removes its classes from the error type
    Given classify returns ConnectionLost | QueryFailed and transient is [ConnectionLost]
    Then the airlock's error type is QueryFailed

  Scenario: a transient list with a retry policy object also removes the classes
    Then the error type is QueryFailed for retry { times: 3 } and for retry {}

  Scenario: retry false keeps the listed classes in the error type
    Then airlock({ classify, transient: [ConnectionLost], retry: false }) has the error type ConnectionLost | QueryFailed

  Scenario: a class without the transient flag cannot be listed
    Then listing QueryFailed, or a class whose flag is false, is a compile error

  Scenario: a retry policy needs a transient list
    Then airlock({ classify, retry: policy }) is a compile error
    And airlock({ classify, retry: true }) with a list is a compile error

  Scenario: the option types build on AirlockBaseOptions
    Then TransientAirlockOptions and NoRetryAirlockOptions are assignable to AirlockBaseOptions
    And TransientAirlockOptions is not assignable to AirlockOptions (its retry is a policy)

  Scenario: FailureClass and TransientClass are exported types
    Then a NamedError class is a FailureClass, and a NamedError class with the flag is a TransientClass
```

Unit tests are generated from this BDD description.
*/
import { airlock } from '../src/airlock.ts';
import type {
  AirlockBaseOptions,
  AirlockOptions,
  AirlockRetry,
  FailureClass,
  NoRetryAirlockOptions,
  TransientAirlockOptions,
  TransientClass,
} from '../src/airlock.ts';
import { NamedError } from '../src/named-error.ts';
import type { Op } from '../src/types.ts';
import {
  expectAssignable,
  expectNotAssignable,
  expectType,
  typeOnly,
} from './support/expect-type.ts';

class ConnectionLost extends NamedError('ConnectionLost')<{ cause: unknown }> {
  readonly transient = true as const;
}
class QueryFailed extends NamedError('QueryFailed')<{ cause: unknown }> {}
class NotSafe extends NamedError('NotSafe')<{ cause: unknown }> {
  readonly transient = false as const;
}

type Failure = ConnectionLost | QueryFailed;
const classify = (thrown: unknown): Failure => new QueryFailed({ cause: thrown });
const call = (): Promise<number> => Promise.resolve(1);
const policy = { times: 3, base: 100, maxDelay: 2000 } satisfies AirlockRetry;

typeOnly(() => {
  expectAssignable<FailureClass, typeof QueryFailed>();
  expectAssignable<TransientClass, typeof ConnectionLost>();
  expectNotAssignable<TransientClass, typeof QueryFailed>();
  expectNotAssignable<TransientClass, typeof NotSafe>();

  const retried = airlock({ classify, transient: [ConnectionLost] });
  expectType<Op<number, QueryFailed>>()(retried(call));
  const withPolicy = airlock({
    classify,
    transient: [ConnectionLost],
    retry: policy,
  });
  expectType<Op<number, QueryFailed>>()(withPolicy(call));
  const withEmpty = airlock({
    classify,
    transient: [ConnectionLost],
    retry: {},
  });
  expectType<Op<number, QueryFailed>>()(withEmpty(call));

  const kept = airlock({ classify, transient: [ConnectionLost], retry: false });
  expectType<Op<number, Failure>>()(kept(call));
  const plain = airlock({ classify, retry: false });
  expectType<Op<number, Failure>>()(plain(call));

  // @ts-expect-error QueryFailed carries no transient flag
  airlock({ classify, transient: [QueryFailed] });
  // @ts-expect-error a class whose flag is false is not transient
  airlock({ classify, transient: [NotSafe] });
  // @ts-expect-error a retry policy needs a transient list
  airlock({ classify, retry: policy });
  // @ts-expect-error retry: true is not accepted with a list
  airlock({ classify, transient: [ConnectionLost], retry: true });
  // @ts-expect-error a policy field has the wrong type
  airlock({ classify, transient: [ConnectionLost], retry: { times: 'three' } });

  expectAssignable<
    AirlockBaseOptions<Failure>,
    TransientAirlockOptions<Failure, [typeof ConnectionLost]>
  >();
  expectAssignable<
    AirlockBaseOptions<Failure>,
    NoRetryAirlockOptions<Failure, [typeof ConnectionLost]>
  >();
  expectNotAssignable<
    AirlockOptions<Failure>,
    TransientAirlockOptions<Failure, [typeof ConnectionLost]>
  >();
});
