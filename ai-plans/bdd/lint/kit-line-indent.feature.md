@lint @EA-03
Feature: lineIndent reads the white space that starts the parser line of a node
  As a codemod author
  I want the white space that starts the line the parser puts a node on
  So that a rewritten declaration keeps its indent
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [LI-01] the leading white space of the line of the node comes back
    Given the call of "  \tfoo();" and the call of "a;\r\n    foo();"
    When lineIndent reads each
    Then they give two spaces with a tab, and four spaces

  Scenario: [LI-02] a node at the start of a file or after other code gives only the white space that starts its line (invalid)
    Given the call of "foo();", of "a;  foo();" and of "  a; foo();"
    When lineIndent reads each
    Then they give an empty text, an empty text and two spaces

  Scenario: [LI-03] lines and white space are those of the parser, and a record without a position throws (exceptional)
    Given a call after a U+2028 separator and four spaces, a call after two U+00A0 spaces and an empty record
    When lineIndent reads each
    Then the first gives the four spaces and the second the two U+00A0 spaces
    And the empty record throws a TypeError
