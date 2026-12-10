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
