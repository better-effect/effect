/*
# schedule/retry-on-error-rename (type scenarios)

Source: #326 (AC 12; owner decisions Q17, Q87 and Q86). Compiled by the package typecheck (tsconfig.spec.json); nothing here runs.
Unit tests are generated from this BDD description.

```gherkin
@schedule @retry @lint @no-retry-if @Q17 @Q87
Feature: schedule/retry-on-error-rename
  As an author whose error predicate sits under retryIf
  I want the rename that the lint rule no-retry-if writes to compile against the real retry
  so that the autofix never leaves code that the compiler refuses.

  Background:
    Given "load" is an op whose value is a Page and whose failures are HttpError and RateLimitError

  @AC-12
  Scenario: [regression] the renamed predicate over every error compiles
    Given the predicate over every error of "load" under retryOnError
    When I call retry on "load"
    Then it compiles

  @AC-12
  Scenario: [regression] the renamed predicate on a marked op that can time out compiles
    Given an op marked idempotent whose failures include TimeoutLimitError
    When I call retry on it with its error predicate under retryOnError
    Then it compiles with no extra argument

  @AC-12 @invalid
  Scenario: [regression] the error predicate left under retryIf is refused
    Given the same predicate under retryIf
    When I call retry on "load"
    Then the compiler reports an error

  @AC-12 @invalid
  Scenario: [regression] a predicate over one error of two is refused under retryOnError
    Given a predicate that takes only RateLimitError, moved unchanged to retryOnError
    When I call retry on "load"
    Then the compiler reports an error

  @AC-12 @invalid
  Scenario: [regression] a predicate that returns a number is refused under retryOnError
    Given a predicate over every error that returns 1, moved unchanged to retryOnError
    When I call retry on "load"
    Then the compiler reports an error

  @AC-12
  Scenario: [regression] a value predicate whose value is an error class compiles under retryIf
    Given an op whose value is HttpError and whose failure is RateLimitError
    When I call retry on it with a retryIf predicate over HttpError
    Then it compiles

  @AC-12
  Scenario: [regression] a predicate with one signature for each channel compiles under retryIf
    Given a predicate that has a signature over the errors and a signature over a Page
    When I call retry on "load" with it under retryIf
    Then it compiles

  @AC-12
  Scenario: [regression] a predicate over a supertype of the value compiles under retryIf
    Given an op whose value is a subclass of HttpError and whose failure is HttpError
    When I call retry on it with a retryIf predicate over HttpError
    Then it compiles
```
*/
import type { Op, TimeoutLimitError } from '@better-effect/core';
import { retry } from '../src/index.ts';
import { typeOnly } from './support/expect-type.ts';

interface Page {
  readonly title: string;
}
interface HttpError {
  readonly name: 'HttpError';
  readonly status: number;
}
interface RateLimitError {
  readonly name: 'RateLimitError';
}
interface DetailedHttpError extends HttpError {
  readonly detail: string;
}
// The marker, spelled structurally (core's own `Idempotent` shape) so this fixture needs no core runtime export.
interface Marker {
  readonly idempotent: true;
}

declare const load: Op<Page, HttpError | RateLimitError>;
declare const marked: Op<Page, HttpError | TimeoutLimitError> & Marker;
declare const valueOp: Op<HttpError, RateLimitError>;
declare const detailed: Op<DetailedHttpError, HttpError>;
// An intersection, because ESLint refuses the overload-literal form of the same two signatures.
declare const eitherChannel: ((subject: HttpError | RateLimitError) => boolean) &
  ((subject: Page) => boolean);

typeOnly(() => {
  // [regression AC-12] the renamed predicate over every error compiles
  retry(load, {
    times: 3,
    retryOnError: (outcome: HttpError | RateLimitError) => outcome.name.length > 0,
  });

  // [regression AC-12] the renamed predicate on a marked op that can time out compiles
  retry(marked, {
    times: 3,
    retryOnError: (outcome: HttpError | TimeoutLimitError) => outcome.name.length > 0,
  });

  // [regression AC-12 invalid] the error predicate left under retryIf is refused
  retry(load, {
    times: 3,
    // @ts-expect-error retryIf takes the value of the op
    retryIf: (outcome: HttpError | RateLimitError) => outcome.name.length > 0,
  });

  // [regression AC-12 invalid] a predicate over one error of two is refused under retryOnError
  retry(load, {
    times: 3,
    // @ts-expect-error retryOnError takes every error of the op
    retryOnError: (failure: RateLimitError) => failure.name.length > 0,
  });

  // [regression AC-12 invalid] a predicate that returns a number is refused under retryOnError
  retry(load, {
    times: 3,
    // @ts-expect-error retryOnError answers with a boolean
    retryOnError: (outcome: HttpError | RateLimitError) => outcome.name.length,
  });

  // [regression AC-12] a value predicate whose value is an error class compiles under retryIf
  retry(valueOp, { times: 3, retryIf: (value: HttpError) => value.status === 503 });

  // [regression AC-12] a predicate with one signature for each channel compiles under retryIf
  retry(load, { times: 3, retryIf: eitherChannel });

  // [regression AC-12] a predicate over a supertype of the value compiles under retryIf
  retry(detailed, { times: 3, retryIf: (value: HttpError) => value.status === 503 });
});
