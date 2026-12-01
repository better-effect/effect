Feature: the report lists every idempotent mark the codemod wrote (T-1178, SP-17)
  As a reviewer of an automatic migration
  I want one report section that names every place where the codemod wrapped a retried op in `idempotent(...)`
  So that I can check by hand that each call is safe to repeat, because the codemod only marks it and proves nothing

  Background:
    Given the migration report is built from the stage results and rendered to Markdown
    And an idempotent mark is the file, the line, the op name and the text of the retry as it stood before the mark

  @SP-17
  Scenario: two marks give two entries in JSON and in Markdown
    Given the stages hand over two marks in two files, in no particular order
    When the report is built and rendered
    Then report.idempotentMarks holds two records, ordered by file then line, each with file, line, op and oldRetry
    And the Markdown has a section "Marked idempotent, not proven" with one line per mark naming file:line, op and the old retry

  @SP-17
  Scenario: no marks keep the section with a dash
    Given the stages hand over no marks
    When the report is built and rendered
    Then report.idempotentMarks is an empty list
    And the Markdown section "Marked idempotent, not proven" holds only "-"

  @SP-17
  Scenario: the real codemod reports each mark it wrote although the retry is rewritten in a later pass
    Given a source file with an op `fetchUser` that retries `Effect.timeout(load(id), '2 seconds')` and a top-level `other` that retries another timeout, and a third retry around a plain op
    When the codemod runs to its fixpoint
    Then the result lists exactly two marks, for `fetchUser` and `other`, with the line of the written `idempotent(` call in the final file
    And each mark keeps the retry text from before the mark and the plain retry is not listed

  @SP-17
  Scenario: a project with no retry has no marks
    Given a source file without any retry
    When the codemod runs
    Then the result lists no mark

  @SP-17
  Scenario: the upgrade report carries the marks of the real pipeline
    Given a tiny Effect project whose op retries a timeout, and the real stages
    When upgrade runs
    Then report.json idempotentMarks has one record for that file and op
    And report.md has the section "Marked idempotent, not proven" naming it

  @SP-17
  Scenario: a retry written over several lines is shown on one line (exceptional)
    Given a mark whose old retry text spans several lines
    When the report is rendered
    Then its Markdown line holds the retry on one line and the JSON keeps the text as it was

  @SP-17
  Scenario: text that is not valid code has no idempotent calls (exceptional)
    Given a text that does not parse
    When the idempotent calls of the text are listed
    Then the list is empty and nothing throws

  @SP-17
  Scenario: the op name is the nearest enclosing op, else the enclosing binding, else a dash
    Given a text with an `idempotent(` call inside `op('fetchUser')(...)`, one at top level inside `const other = ...` and one inside no named binding
    When the idempotent calls of the text are listed
    Then the names are "fetchUser", "other" and "-", each with its 1-based line
