@tools @bench @QG-09 @QS-37
Feature: regression benchmark for core ops against hand-written async (tools/scripts/bench-core.ts)
  As a maintainer
  I want our core ops measured against the same work written as plain async
  So that a change that makes core slower than its limit is seen as a number and an exit code

  Two pairs are measured: "io" reads a small file and "loop" awaits many tiny calls. S(median, spread) is one
  side of a measurement, with the median in milliseconds per sample and the spread as a share of the mean.
  A fake measure returns scripted samples per pair and call, repeats the last one, and records its calls.
  A clean fake gives io S(1.05, 0.01) against S(1, 0.01) and loop S(1.5, 0.01) against S(1, 0.01).
  The limits are 1.1 for io and 2 for loop, a spread of 0.05 or more is noisy, and a noisy pair is measured
  at most two more times. No scenario asserts a measured time.

  Scenario: [BC-01] a ratio at or under the limit passes (valid)
    Given io samples S(1.05, 0.01) and S(1, 0.01), and then S(1.1, 0.01) and S(1, 0.01)
    When each pair of samples is judged with the limit 1.1
    Then the result holds the pair "io", the ratio ours over baseline, the limit, both samples and the verdict "pass"

  Scenario: [BC-02] a ratio over the limit is over (valid)
    Given io S(1.11, 0.01) against S(1, 0.01) with the limit 1.1, and loop S(2.01, 0.01) against S(1, 0.01) with the limit 2
    When both are judged
    Then both verdicts are "over"

  Scenario: [BC-03] a spread of the limit or more is noisy, whatever the ratio (edge)
    Given a spread of exactly 0.05 on ours or on the baseline, with a ratio under or over the limit
    When the pair is judged
    Then the verdict is "noisy"
    And with spreads of 0.0499 or of 0 the verdict follows the ratio

  Scenario Outline: [BC-04] a number that cannot be judged is a RangeError (invalid)
    Given otherwise valid io samples with <broken>
    When the pair is judged
    Then a RangeError is thrown with the message "<message>"

    Examples:
      | broken                                                          | message                                                                              |
      | an ours median of 0, -1, NaN or Infinity                        | io ours: median must be a finite number above 0, got <value>; measure again          |
      | a baseline median of 0, -1, NaN or Infinity                     | io baseline: median must be a finite number above 0, got <value>; measure again      |
      | an ours spread of -0.01, NaN or Infinity                        | io ours: spread must be a finite number of 0 or more, got <value>; measure again     |
      | a baseline spread of -0.01, NaN or Infinity                     | io baseline: spread must be a finite number of 0 or more, got <value>; measure again |
      | the largest number over the smallest positive number as medians | io: ratio must be finite, got Infinity; measure again                                |

  Scenario: [BC-05] a completed task gives its median and spread (valid)
    Given a task outcome "completed" with a p50 of 2, a mean of 2 and a standard deviation of 0.04
    When it is read for the side "ours"
    Then the sample is a median of 2 and a spread of 0.02

  Scenario: [BC-06] a task that did not complete is never a sample (exceptional)
    Given a task outcome "errored" with the error "boom", and an outcome "aborted"
    When each is read for the side "ours"
    Then the first throws "benchmark task ours failed: boom"
    And the second throws "benchmark task ours did not complete (state aborted)"

  Scenario: [BC-07] a noisy pair is measured again and the clean result is kept (valid)
    Given a fake whose io result is noisy on the first call and clean on the second
    When the pair is measured with the limit 1.1 and two reruns
    Then the fake was called twice and the result is the clean one with 2 runs

  Scenario: [BC-08] a pair that stays noisy is measured three times and reported as noisy (edge)
    Given a fake that is always noisy
    When the pair is measured with two reruns
    Then the fake was called three times and the verdict is "noisy" with 3 runs

  Scenario: [BC-08] a clean pair over the limit is not measured again (edge)
    Given a clean fake whose ratio is over the limit
    When the pair is measured with two reruns
    Then the fake was called once and the verdict is "over" with 1 run

  Scenario: [BC-08] an invalid measurement is not measured again (invalid)
    Given a fake whose ours spread is Infinity
    When the pair is measured with two reruns
    Then it rejects with the RangeError of the spread after one call

  Scenario Outline: [BC-09] the command exits by the default limits and reruns (valid)
    Given a fake measure where io is <io> and loop is <loop>
    When the command runs without arguments
    Then it returns <code>
    And a noisy io pair was measured three times

    Examples:
      | io            | loop          | code |
      | at ratio 1.09 | at ratio 1.99 | 0    |
      | at ratio 1.11 | at ratio 1.5  | 1    |
      | at ratio 1.09 | at ratio 2.01 | 1    |
      | always noisy  | at ratio 1.5  | 3    |
      | always noisy  | at ratio 2.5  | 1    |

  Scenario: [BC-10] the command prints one report line per pair, io first (valid)
    Given a fake with io S(1.05, 0.01) against S(1, 0.02) and a clean loop
    When the command runs
    Then it prints "io: ours 1.050 ms, baseline 1.000 ms, ratio 1.05 (limit 1.10), spread 1.0 % / 2.0 %, runs 1: pass"
    And then "loop: ours 1.500 ms, baseline 1.000 ms, ratio 1.50 (limit 2.00), spread 1.0 % / 1.0 %, runs 1: pass"

  Scenario: [BC-10] one named pair is the only one measured and printed (valid)
    Given a clean fake
    When the command runs with "--pair io"
    Then only io was measured and no loop line is printed

  Scenario: [BC-10] the report file holds every pair (valid)
    Given a clean fake and "--out" with a path in an empty folder
    When the command runs
    Then the file parses to version 1, the Node version and one result per pair with pair, ours and baseline
      (median and spread), ratio, limit, verdict and runs

  Scenario: [BC-10] noisy pairs are written as noisy (edge)
    Given a fake whose spreads are always 0.2, and "--out"
    When the command runs
    Then it returns 3
    And the file holds both pairs with the verdict "noisy", 3 runs and all four spreads 0.2

  Scenario Outline: [BC-11] a wrong argument is named, with the valid ones (invalid)
    Given the arguments <arguments>
    When the command runs
    Then it returns 2 and the error names <named>, "--pair io|loop" and "--out <path>"

    Examples:
      | arguments   | named  |
      | --pair fast | fast   |
      | --out       | --out  |
      | --fast      | --fast |

  Scenario: [BC-11] a measure that fails is printed and nothing passes (exceptional)
    Given a measure that throws "benchmark task ours failed: boom"
    When the command runs
    Then it returns 2 and prints that message

  Scenario: [BC-11] a missing core build says how to build it (exceptional)
    Given a core file path that does not exist
    When the command runs with that core file
    Then it returns 2 with "core build not found at <path>: run pnpm nx build core"

  Scenario Outline: [BC-11] an invalid spread writes no report file (invalid)
    Given a fake whose ours spread is <value>, and "--out"
    When the command runs
    Then it returns 2 with "io ours: spread must be a finite number of 0 or more, got <value>; measure again"
    And the report file does not exist

    Examples:
      | value    |
      | Infinity |
      | NaN      |
      | -0.01    |

  Scenario: [BC-11] a core that returns a defect writes no report file (exceptional)
    Given a core file whose run resolves a result of kind "defect"
    When the command runs the io pair with that core file and "--out"
    Then it returns 2, the error contains "benchmark task ours failed: io: run returned defect, expected ok"
    And the report file does not exist

  Scenario Outline: [BC-11] a report that cannot be published is reported for this run only (exceptional)
    Given a report file that holds "old report", a clean fake, "--out" with that file, and a file system where <failure>
    When the command runs
    Then it returns 2 with "could not write <path>: <error>; this run did not publish its report"
    And the file still holds "old report"
    And <after>

    Examples:
      | failure                                           | error  | after                                           |
      | the rename rejects with EXDEV                     | EXDEV  | no temporary folder of the report is left       |
      | the write stores part of the report, then ENOSPC  | ENOSPC | no temporary folder of the report is left       |
      | creating the temporary folder rejects with EACCES | EACCES | no temporary folder is made and nothing removed |

  Scenario: [BC-11] a failed cleanup after a failed rename names the folder to remove (exceptional)
    Given a report file that holds "old report", a clean fake, and a file system where the rename rejects with EXDEV
      and the removal rejects with EBUSY
    When the command runs
    Then it returns 2 with "could not write <path>: EXDEV; this run did not publish its report; also remove <folder> by hand (EBUSY)"
    And that folder exists and the report file still holds "old report"

  Scenario: [BC-11] a failed cleanup after publishing is only a warning (exceptional)
    Given a report file that holds "old report", a clean fake, and a file system where only the removal rejects with EBUSY
    When the command runs
    Then it returns 0 and the report file holds the new report
    And the error stream holds one line "wrote <path>, but could not remove <folder> (EBUSY); remove it by hand"
    And that folder exists and holds no report

  Scenario: [BC-11] the report replaces the old file and leaves no temporary folder (valid)
    Given a report file that holds "old report", a clean fake and the default file system
    When the command runs with "--out"
    Then it returns 0, the file holds the new report and no temporary folder of the report is left

  Scenario: [BC-11] a run that fails while another waits to publish leaves the other report whole (exceptional)
    Given a report file that holds "old report" and two runs with a clean fake that write to it
    And run A waits before its rename, and run B stores part of its report and then fails with ENOSPC
    When A has reached its rename, B runs to its end, and then A goes on
    Then A returns 0 and B returns 2 with only "could not write <path>: ENOSPC; this run did not publish its report"
    And the file holds the complete report of A and the folder holds only that file

  Scenario: [BC-11] a run that publishes while another is about to fail stays published (exceptional)
    Given a report file that holds "old report" and two runs with a clean fake that write to it
    And run B stores part of its report and then waits before it fails with ENOSPC
    When B has stored that part, A runs to its end, and then B goes on
    Then A returns 0 and B returns 2 with only "could not write <path>: ENOSPC; this run did not publish its report"
    And the file holds the complete report of A and the folder holds only that file

  Scenario: [BC-12] the real core is measured against the baseline on small counts (valid)
    Given the op and run of the core package, 1000 loop calls, 5 reads, 2 samples each and an empty temporary root
    When the loop pair and then the io pair are measured
    Then every side has a finite median above 0 and a spread of 0 or more
    And the temporary root is empty afterwards

  Scenario: [BC-13] the repository wires the benchmark outside the check gate (valid)
    Given the tools project file, the root package manifest, the package manifests and the pnpm workspace file
    Then the target "bench" runs "node tools/scripts/bench-core.ts", is not cached and depends on the build of core
    And tinybench is a root development dependency from the catalog, which pins it to 6.2.5
    And no package manifest under the packages folder names tinybench
    And the check script does not run bench

  Scenario Outline: [BC-16] a result that is not the expected ok value fails the measurement (exceptional)
    Given a fake core whose run resolves the good value on every call except <calls>
    When the <pair> pair is measured on 1000 loop calls or 5 reads with 2 samples
    Then it rejects with "benchmark task ours failed: <message>"
    And the temporary root is empty afterwards

    Examples:
      | pair | calls                                   | message                                                                   |
      | loop | warm-up call 1, a failure               | loop: run returned failure, expected ok; run pnpm nx test core            |
      | loop | warm-up call 500, a defect              | loop: run returned defect, expected ok; run pnpm nx test core             |
      | loop | timed call 1500, an abort               | loop: run returned aborted, expected ok; run pnpm nx test core            |
      | loop | timed call 1500, ok without a value     | loop: run returned ok without a number value; run pnpm nx test core       |
      | loop | timed call 1500, ok with 2              | loop: run returned ok with value 2, expected 1; run pnpm nx test core     |
      | loop | timed calls 1500 and 1501, ok with 0, 2 | loop: run returned ok with value 0, expected 1; run pnpm nx test core     |
      | io   | timed call 8, a defect                  | io: run returned defect, expected ok; run pnpm nx test core               |
      | io   | timed call 8, ok with 4095              | io: run returned ok with value 4095, expected 4096; run pnpm nx test core |
      | io   | timed calls 8 and 9, ok with 4095, 4097 | io: run returned ok with value 4095, expected 4096; run pnpm nx test core |

  Scenario: [BC-17] a checked value is returned (valid)
    Given an ok result with the value 1 for loop, and the baseline value 4096 for io
    When each is checked against its expected value
    Then it is returned

  Scenario Outline: [BC-17] a wrong value is rejected on either side (invalid)
    Given <value>
    When it is checked
    Then it throws "<message>"

    Examples:
      | value                             | message                                                                 |
      | the io baseline value 4095        | io: the baseline returned 4095, expected 4096; check the benchmark file |
      | the loop baseline value 0         | loop: the baseline returned 0, expected 1; check the benchmark file     |
      | an io ok result with a text value | io: run returned ok without a number value; run pnpm nx test core       |
