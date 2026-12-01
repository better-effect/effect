Feature: the harness builds the bundle before it runs the tests on each side
  As a developer whose tests read the built bundle (for example dist/lambda.mjs)
  I want each side built before its tests run
  So that a fresh before worktree does not fail a bundle-reading test and exit 4 for nothing

  Background:
    Given the harness measures the before side, then the after side
    And each side measures bundle, tests, type-check and runtime with replaceable measures

  @T-1011
  Scenario: on each side the bundle is built before the tests run
    When the harness runs
    Then the measures ran in the order bundle, tests, type-check on the before side and then on the after side

  @T-1011
  Scenario: a test that reads the bundle passes on a fresh before side
    Given a test that fails while its side has no bundle yet
    When the harness runs without --gate
    Then the test passed on both sides, the comparison is equal and the exit code is 0

  @T-1011
  Scenario: a failing bundle build on the before side stops before its tests run
    Given the bundle build fails on the before side with BenchError build/failed
    When the harness runs
    Then it rejects with that BenchError
    And no tests ran on either side

  @T-1011
  Scenario: the raw output of a project that does not minify records its gzip-9 size
    Given a config without `minify: true`, a raw output and a minified output
    When measureBundles runs
    Then rawGzip is the gzip level 9 size of the raw output and minGzip that of the minified output

  @T-1011
  Scenario: a project that already minifies records rawGzip equal to minGzip
    Given a config with `minify: true`
    When measureBundles runs
    Then rawGzip equals minGzip
