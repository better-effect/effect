@schedule @S-schedule-03 @D-52
Feature: schedule/policy-info-types
  As an author of retry policies
  I want the policy record typed as the API source declares it
  So that a policy written or driven by hand against the spec compiles, and the retired names fail

  Each scenario writes one consumer file into a scratch folder of the package, under its node_modules (which scans of
  the repository skip), and compiles it with the repository's strict flags, in a project of that one file that emits
  nothing. A compile counts only when the compiler ran: it started and did not
  time out.

  Scenario: a consumer written against PolicyInfo compiles clean
    Given a consumer with a Policy that has default type arguments, a Policy<Error, string> that checks the types of
    error, value, startedAt and random(), a PolicyInfo<Error, string> built by hand with neither error nor value,
    and an interface that extends PolicyInfo<Error>
    When it is compiled
    Then the compiler ran, exited with status 0 and printed no line

  Scenario: the retired record names are not exported
    Given a consumer that imports RetryFailureInfo, RetryInfo and RetryValueInfo and uses all three
    When it is compiled
    Then the compiler ran and exited with a non-zero status
    And every printed line is a diagnostic in that consumer with code TS2305 or TS2724
    And the members the diagnostics call missing ("has no exported member") are the three names, one each;
    a name that the compiler only suggests does not count

  Scenario: [regression] a callback that checks for the optional fields compiles before and after
    Given a consumer that retries an Op<string, Fail> with a policy that reads info.value only after checking that
    it is there, and an onAttempt that reads info.error only after 'error' in info
    When it is compiled
    Then the compiler ran, exited with status 0 and printed no line

  Scenario: a callback that relied on union narrowing no longer compiles (the documented break)
    Given a consumer whose policy reads info.value.length where 'error' in info is false
    When it is compiled
    Then the compiler ran and exited with a non-zero status
    And it printed exactly one line, a TS18048 diagnostic in that consumer
