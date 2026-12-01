/* eslint-disable @typescript-eslint/no-unused-vars -- compile-time fixture: values exist only to be checked by the type checker */
/*
# schedule/retry-safe (type scenarios)

Source: T-1110 (DL-48, DV-38). Compiled by the package typecheck (test/tsconfig.spec.json); nothing here runs.
Unit tests are generated from this BDD description.

```gherkin
@schedule @retry @DL-48 @DV-38
Feature: schedule/retry-safe
  As an author who retries ops
  I want the compiler to refuse a retry of an op that can time out unless the op is marked idempotent
  so that a run that timed out but is still going on the other side is never started twice by accident.

  @DL-48 @DV-38 @invalid
  Scenario: an op that can fail with TimeoutLimitError and is not marked is refused
    Given an unmarked op whose failures include TimeoutLimitError (a plain op passed through timeout)
    When I call retry on it
    Then the compiler reports an error that one more argument, markTheOpIdempotent, is expected

  @DL-48 @DV-38
  Scenario: a marked op that can fail with TimeoutLimitError is accepted
    Given the same op carrying the Idempotent marker
    When I call retry on it
    Then it compiles and the result keeps the value, error and deps types

  @DL-48 @DV-38
  Scenario: an op whose failures do not include TimeoutLimitError is unaffected
    Given an unmarked op with only a custom typed failure
    When I call retry on it
    Then it compiles with no extra argument

  @DL-48 @DV-38
  Scenario: an op with no typed failure is unaffected
    Given an unmarked op whose failure type is never
    When I call retry on it
    Then it compiles

  @DL-48 @DV-38 @exceptional
  Scenario: an op whose failure type is any is not checked
    Given an unmarked op whose failure type is any
    When I call retry on it
    Then it compiles

  @DL-48 @DV-38 @invalid
  Scenario: a timeout with a fallback loses the marker and is refused
    Given a marked op wrapped by timeout with an orElse fallback that can still fail with TimeoutLimitError
    When I call retry on it
    Then the compiler asks for markTheOpIdempotent

  @DL-48 @DV-38 @invalid
  Scenario: the extra argument cannot be satisfied with a value
    Given an unmarked op that can fail with TimeoutLimitError
    When I call retry with any value in the extra position
    Then the compiler reports an error
```
*/
import { timeout } from '@better-effect/core';
import type { Op, TimeoutLimitError } from '@better-effect/core';
import { retry } from '../src/index.ts';
import { expectEqual, typeOnly } from './support/expect-type.ts';

// The marker, spelled structurally (core's own `Idempotent` shape) so this fixture needs no core runtime export.
interface Marker {
  readonly idempotent: true;
}
interface Flaky {
  readonly name: 'Flaky';
}

declare const plain: Op<number, Flaky, { readonly id: number }>;
declare const marked: Op<number, Flaky, { readonly id: number }> & Marker;
declare const noFailure: Op<number, never, { readonly id: number }>;
declare const anyFailure: Op<number, any, { readonly id: number }>; // eslint-disable-line @typescript-eslint/no-explicit-any -- the any-typed failure edge is the scenario
declare const timedOutOnly: Op<number, TimeoutLimitError, { readonly id: number }>;

typeOnly(() => {
  // [DL-48 DV-38 invalid] unmarked op that can fail with TimeoutLimitError
  // @ts-expect-error markTheOpIdempotent: one more argument is expected
  retry(timeout(plain, 1_000), { times: 2 });

  // [DL-48 DV-38] marked op with TimeoutLimitError
  const kept = retry(timeout(marked, 1_000), { times: 2 });
  expectEqual<typeof kept, Op<number, Flaky | TimeoutLimitError, { readonly id: number }>>();

  // [DL-48 DV-38] failures without TimeoutLimitError are unaffected
  retry(plain, { times: 2 });
  retry(noFailure, { times: 2 });

  // [DL-48 DV-38 exceptional] any-typed failure is not checked
  retry(anyFailure, { times: 2 });

  // [DL-48 DV-38 invalid] a fallback drops the marker; the fallback itself can time out
  // @ts-expect-error markTheOpIdempotent: one more argument is expected
  retry(timeout(marked, 1_000, { orElse: () => timedOutOnly }), { times: 2 });

  // [DL-48 DV-38 invalid] no value can fill the extra argument
  // @ts-expect-error nothing is assignable to never
  retry(timeout(plain, 1_000), { times: 2 }, true);
});
