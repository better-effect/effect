@lint @EA-03 @Q18
Feature: kit import line edit
  importLineEdit inserts one line after the last import of a program, or at the start of a program
  without an import. It adds nothing else, so the output of the rules that use it does not change.
  LINE is "import { flip } from './migrated/flip.ts';" and "\n" is a line break.
  The fixer of these scenarios answers { range, text } for replaceTextRange(range, text).
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [LE-01] the line goes after the last import, also when the import is not first (valid)
    Given the programs "import a from 'a';\nimport b from 'b';\nrun();\n" and "run();\nimport a from 'a';\nrun();\n"
    When importLineEdit runs on each with LINE
    Then the edits are the ranges [37, 37] and [25, 25] with the text "\n" and LINE
    And the sources become "import a from 'a';\nimport b from 'b';\nLINE\nrun();\n" and "run();\nimport a from 'a';\nLINE\nrun();\n"

  Scenario: [LE-02] a program without an import gets the line at its start (valid)
    Given the program "run();\n" and the empty text
    When importLineEdit runs on each with LINE
    Then each edit is the range [0, 0] with the text LINE and "\n"
    And the sources become "LINE\nrun();\n" and "LINE\n"

  Scenario: [LE-03] a program record without a body gets the line at its start (exceptional)
    Given the record { type: "Program" }
    When importLineEdit reads it with LINE
    Then the edit is exactly the range [0, 0] with the text LINE and "\n"

  Scenario: [LE-04] code after the last import on the same line stays after the inserted line (invalid)
    Given the programs "import a from 'a'; run();\n" and "import a from 'a' // note\nrun();\n"
    When importLineEdit runs on each with LINE
    Then the edits are at the offsets 18 and 17
    And the sources become "import a from 'a';\nLINE run();\n" and "import a from 'a'\nLINE // note\nrun();\n"
