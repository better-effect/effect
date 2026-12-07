Feature: a bundle gate miss reports the numbers of the measure that missed
  As a developer reading the bench report
  I want each missed size measure to carry its own before, after and limit
  So that a miss on the minified size never shows the smaller gzip numbers and looks like a pass

  Background:
    Given a before side and an after side with one entry, lambda
    And the bundle gate allows no growth in either the minified or the min+gzip size

  @T-1283
  Scenario: only the minified size grows
    Given the minified size goes from 1034 to 1038 while the min+gzip size goes from 624 to 565
    When the harness runs with --gate
    Then there is exactly one miss, for the bundle gate, entry lambda, measure min, before 1034, after 1038, limit 1034
    And the exit code is 5

  @T-1283
  Scenario: only the min+gzip size grows
    Given the minified size shrinks while the min+gzip size goes from 624 to 630
    When the harness runs with --gate
    Then there is exactly one miss, measure minGzip, before 624, after 630, limit 624

  @T-1283
  Scenario: both sizes grow
    Given the minified size and the min+gzip size both grow
    When the harness runs
    Then there are two misses for lambda, one with measure min and one with measure minGzip, each with its own numbers

  @T-1283
  Scenario: neither size grows
    Given both sizes shrink or stay equal
    When the harness runs with --gate
    Then there are no misses and the exit code is 0

  @T-1283
  Scenario: an entry that exists only before is not judged
    Given the after side lacks the entry lambda
    When the harness runs with --gate
    Then there are no bundle misses
