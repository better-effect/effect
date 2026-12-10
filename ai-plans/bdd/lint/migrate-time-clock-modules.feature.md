# Feature: the clock migration in modules by concern (packages/lint, src/rules/migrate-time)

@lint @EA-04
Feature: lint/migrate-time-clock-modules
  As a maintainer of the lint package
  I want clock-layer planning and clock-use rewriting in modules of their own
  So that each file has one reason to change and stays small.

  Source: #939. The modules and their runtime exports:
    | module           | runtime exports                                                                      |
    | clock-context.ts | argumentsOf, textOf                                                                   |
    | clock-layer.ts   | FAKE_CLOCK_NAME, clockEffectLayerPlan, clockLayerPlan, isClockEffectLayerCall,        |
    |                  | isClockEffectLayerPart, isClockLayerCall, isTestClockLayerCall, singleFakeClockName,  |
    |                  | testClockLayerPlan                                                                    |
    | clock-use.ts     | isMoverCall, planMovers, provideClockPlan                                             |
    | clock.ts         | the twelve names of clock-layer.ts and clock-use.ts                                   |
  "The entry" is clock.ts. A "clock file" is a file "clock*.ts" of the folder.
  What the clock migration reports and rewrites is guarded by the existing specs of the lint and cli packages.
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [CK-01] [regression] the entry keeps its twelve runtime exports (valid)
    Given the entry
    When it is loaded
    Then its runtime exports are exactly the nine names of clock-layer.ts and the three names of clock-use.ts of the table

  Scenario: [CK-02] each module exports its own names and the entry passes them on (valid)
    Given the three modules behind the entry
    When they and the entry are loaded
    Then each module exists and its runtime exports are exactly its row of the table
    And every name of clock-layer.ts and of clock-use.ts is the very same value on the entry

  Scenario: [CK-03] each clock file stays within 400 lines, a last line without a newline counted (exceptional)
    Given a line count that includes a last line without a newline
    Then a text of 401 lines counts 401 with and without the final newline, one of 400 lines counts 400 and an empty text 0
    And no clock file has more than 400 lines

  Scenario: [CK-04] no module behind the entry depends on it, however the specifier is spelled (invalid)
    Given the files a module depends on, resolved as TypeScript resolves them with the options of packages/lint/tsconfig.lib.json
    Then a module of the folder that holds only one of the following depends on exactly the entry:
      a type import of "./clock.js", a type import of "./clock.ts", a value import of "./clock.js",
      a re-export of "./clock.js", a type re-export of "./clock.js", a dynamic import of "./clock.js",
      a dynamic import of "./clock.js" written as a template literal, a dynamic import whose literal stands in
      parentheses with "satisfies" and "as", one with an angle-bracket type assertion, one with a non-null mark,
      one whose literal stands in parentheses that carry a non-null mark, a namespace re-export of "./clock.js",
      a type namespace re-export of "./clock.js", and the type "import('./clock.js').ClockContext"
    And each of the three modules behind the entry exists
    And none of them depends on the entry
