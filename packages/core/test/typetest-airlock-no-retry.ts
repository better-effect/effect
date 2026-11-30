/*
# core/airlock-no-retry-option (type scenarios)

Source: T-1200a (D-H7-01). Compiled by the package typecheck (test/tsconfig.spec.json); nothing here runs.

```gherkin
@core @airlock @D-H7-01
Feature: core/airlock-no-retry-option
  As an author who migrates code that calls a library which throws untyped errors
  I want to write down, on the airlock itself, that it never retries
  so that the "no retry" choice is visible at the call site and no hidden default is implied.

  @SP-12 @DL-56 @DV-14 @QS-34
  Scenario: an airlock written with retry: false makes exactly one call per run
  (runtime: test/airlock-no-retry.spec.ts; here: the options literal compiles)

  @QS-34 @CC-15
  Scenario: an airlock without the retry field behaves as before
  (here: the options literal without retry still compiles)

  @D-H7-01
  Scenario: the options type is built on a shared base that only holds classify
    Given AirlockBaseOptions<C> is exported as a type
    Then { classify } is assignable to AirlockBaseOptions<C>
    And AirlockOptions<C> is assignable to AirlockBaseOptions<C>
    And the retry field of AirlockOptions<C> has the type false or undefined

  @D-H7-01 @QS-34
  Scenario Outline: any retry value other than false is rejected by the type checker
    When I write airlock({ classify, retry: <value> })
    Then the compiler reports an error on that line
    Examples: true, {}, { times: 3 }, 'no', 0
```

Unit tests are generated from this BDD description.
*/
import { airlock } from '../src/airlock.ts';
import type { AirlockOptions } from '../src/airlock.ts';
import type { AirlockBaseOptions } from '../src/index.ts';
import {
  expectAssignable,
  expectEqual,
  expectNotAssignable,
  typeOnly,
} from './support/expect-type.ts';

const classify = (thrown: unknown): Error => new Error(String(thrown));

typeOnly(() => {
  airlock({ classify, retry: false });
  airlock({ classify });
  airlock({ classify, retry: undefined });

  expectAssignable<AirlockBaseOptions<Error>, { readonly classify: (thrown: unknown) => Error }>();
  expectAssignable<AirlockBaseOptions<Error>, AirlockOptions<Error>>();
  expectEqual<AirlockOptions<Error>['retry'], false | undefined>();
  expectNotAssignable<
    AirlockOptions<Error>,
    { readonly classify: typeof classify; readonly retry: true }
  >();

  // @ts-expect-error retry only accepts false
  airlock({ classify, retry: true });
  // @ts-expect-error a policy object without a transient list is not an accepted marker
  airlock({ classify, retry: {} });
  // @ts-expect-error a retry policy object is not accepted on a plain airlock
  airlock({ classify, retry: { times: 3 } });
  // @ts-expect-error retry is not a string
  airlock({ classify, retry: 'no' });
  // @ts-expect-error retry is not a number
  airlock({ classify, retry: 0 });
});
