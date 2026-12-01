@schedule @retry @DL-48 @DV-38
Feature: schedule/retry-safe
  As an author who retries ops
  I want the compiler to refuse a retry of an op that can time out unless the op is marked idempotent
  so that a run that timed out but is still going on the other side is never started twice by accident.

  @DL-48 @DV-38 @invalid
  Scenario: an op that can fail with Timeout and is not marked is refused
    Given an unmarked op whose failures include Timeout (a plain op passed through timeout)
    When I call retry on it
    Then the compiler reports an error that one more argument, markTheOpIdempotent, is expected

  @DL-48 @DV-38
  Scenario: a marked op that can fail with Timeout is accepted
    Given the same op carrying the Idempotent marker
    When I call retry on it
    Then it compiles and the result keeps the value, error and deps types

  @DL-48 @DV-38
  Scenario: an op whose failures do not include Timeout is unaffected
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
    Given a marked op wrapped by timeout with an orElse fallback that can still fail with Timeout
    When I call retry on it
    Then the compiler asks for markTheOpIdempotent

  @DL-48 @DV-38 @invalid
  Scenario: the extra argument cannot be satisfied with a value
    Given an unmarked op that can fail with Timeout
    When I call retry with any value in the extra position
    Then the compiler reports an error
