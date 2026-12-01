/* eslint-disable @typescript-eslint/no-unused-vars -- compile-time fixture: values exist only to be checked by the type checker */
/*
# core/idempotent (type scenarios)

Source: T-1106 (DL-48, DV-38). Compiled by the package typecheck (test/tsconfig.spec.json); nothing here runs.

```gherkin
@core @idempotent @DL-48
Feature: core/idempotent
  As an author who marks ops as safe to repeat
  I want the marker to be visible in the type of the op
  so that later modules can demand it at compile time.

  @DL-48 @DV-38
  Scenario: idempotent keeps value, error and deps types and adds Idempotent
    Given an op of type Op<number, string, { id: number }>
    Then idempotent(op) has the type Op<number, string, { id: number }> & Idempotent

  @DL-48 @DV-38
  Scenario: timeout keeps the marker only when the op carries it and no fallback is given
    Given a marked op and an unmarked op of the same type
    Then timeout(marked, 10) is Op<A, E | TimeoutLimitError, R> & Idempotent
    And timeout(unmarked, 10) is Op<A, E | TimeoutLimitError, R> and not Idempotent
    And timeout(marked, 10, { orElse }) is not Idempotent

  @DL-48 @invalid
  Scenario: the marker cannot be written to
    When I assign to the idempotent property of a marked op
    Then the compiler reports an error on that line

  @DL-48 @invalid
  Scenario: only an op can be marked
    When I write idempotent(42) or idempotent({})
    Then the compiler reports an error on each line
```

Unit tests are generated from this BDD description.
*/
import { idempotent } from '../src/idempotent.ts';
import type { Idempotent } from '../src/idempotent.ts';
import { timeout } from '../src/timeout.ts';
import type { TimeoutLimitError } from '../src/named-error.ts';
import type { Op } from '../src/types.ts';
import {
  expectAssignable,
  expectEqual,
  expectNotAssignable,
  typeOnly,
} from './support/expect-type.ts';

declare const plain: Op<number, string, { readonly id: number }>;

typeOnly(() => {
  const marked = idempotent(plain);
  expectEqual<typeof marked, Op<number, string, { readonly id: number }> & Idempotent>();

  const kept = timeout(marked, 10);
  expectEqual<
    typeof kept,
    Op<number, string | TimeoutLimitError, { readonly id: number }> & Idempotent
  >();

  const unmarked = timeout(plain, 10);
  expectEqual<typeof unmarked, Op<number, string | TimeoutLimitError, { readonly id: number }>>();
  expectNotAssignable<Idempotent, typeof unmarked>();

  const withFallback = timeout(marked, 10, { orElse: () => plain });
  expectNotAssignable<Idempotent, typeof withFallback>();
  expectAssignable<Idempotent, typeof kept>();

  // @ts-expect-error the marker is read-only
  marked.idempotent = true;
  // @ts-expect-error a number is not an op
  idempotent(42);
  // @ts-expect-error a plain object is not an op
  idempotent({});
});
