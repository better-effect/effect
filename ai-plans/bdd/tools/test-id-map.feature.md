Feature: Test-id map of lint rule specs (DL-69, Q-P3-44, G6 QS-49)
  A bracket id is the text between "[" and "]" in a test title, in lower case words joined by "-".
  A mention is one place where a spec names a rule id; it proves the rule only when a test runs there.
  A leaf (it, test) proves with an imported callee, a supported modifier and a function body of the file.
  A suite (describe) proves when it runs and holds at least one registration statement that proves.
  A harness call (runRuleCases) proves with an exact id, an active host and a non-empty case array.

  Scenario: [TM-01] a bracketed title of a test that runs is one proving mention
    Given it("[a-rule] reports x", () => {}) on line 3 of packages/lint/test/rules/x.spec.ts
    Then there is exactly one mention with the id, that file, line 3, kind "title" and proves true

  Scenario: [TM-02] the other title forms prove too
    Given test, it.only, it.concurrent, a template title and a title with two ids, each in its own source
    Then each id gives one proving title mention on its own line

  Scenario: [TM-03] text outside titles is never read (invalid)
    Given an id in a line comment, a block comment, another string or an interpolation
    And the forms [a-rule:3], [A-Rule], [T-1384] and [B-core-01]
    Then there is no mention

  Scenario: [TM-04] a skipped, todo or callback-less test does not prove (invalid)
    Given it.skip with a body, it.todo without one and it without a body
    Then each gives a title mention that does not prove

  Scenario: [TM-05] a skipped suite reaches every nested call (invalid)
    Given describe.skip around a bracketed test and an active harness call
    Then all three mentions do not prove

  Scenario: [TM-06] a suite title proves only when the suite registers a test
    Given an empty suite, a suite with only a skipped test, a suite with a test and a suite with a harness call
    Then the first two do not prove and the last two do

  Scenario: [TM-07] a harness call with an active host and cases proves
    Given cases and options that resolve through top-level constants, shorthand properties and spreads
    Then there is exactly one proving harness mention with the line of the call
    And the oxlint host alone proves when not typed, and the eslint host proves when typed
    And a call proves when its only case comes from a spread of a non-empty top-level constant

  Scenario: [TM-08] a harness call with no active host or no known case does not prove (invalid)
    Given empty arrays, spreads of empty arrays, a call result, an imported name,
      the oxlint host alone when typed, or no host
    Then each gives a harness mention that does not prove

  Scenario: [TM-09] a harness label that is not an exact id gives no mention (invalid)
    Given names with a suffix, a constant or a template with an interpolation
    Then there is no mention

  Scenario: [TM-10] a call outside the registration boundary does not prove (invalid)
    Given calls in a function, a stored arrow, a test body, a branch, a loop or a larger expression
    And a suite that holds only a helper function
    Then every title mention is kept and no mention proves

  Scenario: [TM-11] broken syntax and cyclic spreads end without a throw (exceptional)
    Given a source that does not parse cleanly, a constant that spreads itself and two that spread each other
    Then the scan returns and the cyclic cases do not prove

  Scenario: [TM-12] the harness forms of the repository are understood
    Given migrate-run.spec.ts, no-floating-op.spec.ts and migrate-emitted-name-aliases.spec.ts of the lint rules
    Then migrate-run, no-floating-op and migrate-combinators each have a proving harness mention

  Scenario: [TM-13] only supported registration forms prove (invalid)
    Given options, a call or an imported name in the body position, or an unknown modifier
    And a shadowed or redeclared callee, a callee that is not imported, a harness module at another path,
      or a type-only import
    Then each mention is kept and does not prove
    But it.concurrent, a body that names a function of the file and a plain test prove, and an alias gives no mention

  Scenario: [TM-14] focused tests follow the focus rules of the runner
    Given a focused test, a focused suite, a focused test inside a suite and one inside a skipped suite
    Then every mention is kept, only what the runner would run proves, and nothing under a skipped suite proves

  Scenario: [TM-15] an only call in a branch leaves the whole file without proof (invalid, #906)
    Given if (true) { it.only(...) } beside a test, a harness call and a suite that would prove on their own
    And a second file that also holds a focused test at the top level
    Then every mention is kept and no mention proves

  Scenario: [TM-16] an only call in any other position that is not modelled does the same (invalid, #906)
    Given an only call in a helper, a test body, a larger expression, a loop, a branch or a helper in a suite
    Then the sibling test of that file does not prove

  Scenario: [TM-17] a file without an only call keeps its proofs (#906)
    Given calls outside the boundary without "only", the word in a string and an only method of another object
    Then the registration statements prove as before
