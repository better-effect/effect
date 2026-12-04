@lint @EA-03 @Q18
Feature: kit exit report
  reportExitRewrite reports a rewrite of an exit as it is when every use of the exit is understood.
  Otherwise it reports each use that is left over, and offers the fix once.
  A rewrite is { node, messageId, fix }.
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [XR-01] without a leftover use the rewrite itself is reported (valid)
    Given a context that records reports
    When reportExitRewrite runs with a rewrite and no leftover use
    Then there is exactly one report, equal to the rewrite

  Scenario: [XR-02] with two leftover uses each use is reported and only the first carries the fix (invalid)
    Given a context that records reports
    When reportExitRewrite runs with a rewrite and two leftover uses
    Then there are exactly two "fallbackExitUsage" reports on the uses, in order
    And only the first has a "fix" key, the fix of the rewrite

  Scenario: [XR-03] an error of report reaches the caller (exceptional)
    Given a context whose report throws
    When reportExitRewrite runs with a rewrite and two leftover uses
    Then the same error reaches the caller after exactly one call
