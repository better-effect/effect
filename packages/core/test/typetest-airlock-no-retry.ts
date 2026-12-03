/*
# core/airlock-no-retry-option (type scenarios)

Source: T-1200a (D-H7-01), rewritten by #740 (DL-169). Compiled by the package typecheck (test/tsconfig.spec.json); nothing here runs.

```gherkin
@core @airlock @D-H7-01 @DL-169
Feature: core/airlock-no-retry-option (types)
  As an author who migrates code that calls a library which throws untyped errors
  I want to write down, on the airlock itself, that it never retries
  so that the "no retry" choice is visible at the call site.

  @SP-12 @DL-56 @DV-14 @QS-34
  Scenario: the options literals compile
    Then airlock({ classify, retryOnError: false }) and airlock({ classify }) compile

  @D-H7-01
  Scenario: the options type is built on a shared base that only holds classify
    Given AirlockBaseOptions<C> is exported as a type
    Then { classify } is assignable to AirlockBaseOptions<C>
    And AirlockOptions<C> is assignable to AirlockBaseOptions<C>

  @D-H7-01 @DL-169
  Scenario Outline: retry is not an option
    When I write airlock({ classify, retry: <value> })
    Then the compiler reports an error on that line
    Examples: false, true, {}, { times: 3 }, 'no', 0
```

Unit tests are generated from this BDD description.
*/
import { airlock } from '../src/airlock.ts';
import type { AirlockOptions } from '../src/airlock.ts';
import type { AirlockBaseOptions } from '../src/index.ts';
import { expectAssignable, typeOnly } from './support/expect-type.ts';

const classify = (thrown: unknown): Error => new Error(String(thrown));

typeOnly(() => {
  airlock({ classify, retryOnError: false });
  airlock({ classify });

  expectAssignable<AirlockBaseOptions<Error>, { readonly classify: (thrown: unknown) => Error }>();
  expectAssignable<AirlockBaseOptions<Error>, AirlockOptions<Error>>();

  // @ts-expect-error retry is not an option, not even false
  airlock({ classify, retry: false });
  // @ts-expect-error retry is not an option
  airlock({ classify, retry: true });
  // @ts-expect-error retry is not an option
  airlock({ classify, retry: {} });
  // @ts-expect-error retry is not an option
  airlock({ classify, retry: { times: 3 } });
  // @ts-expect-error retry is not an option
  airlock({ classify, retry: 'no' });
  // @ts-expect-error retry is not an option
  airlock({ classify, retry: 0 });
});
