# Feature: the cache migration in modules by concern (packages/lint, src/rules/migrate-cache)

@lint @EA-04
Feature: lint/migrate-cache-modules
  As a maintainer of the lint package
  I want the shared readers, the memo call, constructions and uses of the cache migration in modules of their own
  So that each file has one reason to change and stays small.

  Source: #963. The modules and their runtime exports:
    | module                         | runtime exports                                                |
    | migrate-cache/cache-file.ts    | isFunctionExpression, propertyName, receiverText, replaceFix,  |
    |                                | textOf                                                         |
    | migrate-cache/memo-call.ts     | DEFAULT_KEY_PARAM, SHAPE_PROBLEM, memoCallOf, memoText         |
    | migrate-cache/construction.ts  | migrateMake                                                    |
    | migrate-cache/cache-use.ts     | checkAwait, checkYield, migrateCall                            |
    | migrate-cache.ts               | DEFAULT_KEY_PARAM, migrateCacheRule                            |
  "The entry" is migrate-cache.ts. "The four modules" are the other rows of the table.
  What the cache migration reports and rewrites is guarded by the existing specs of the lint and cli packages.
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [MC-01] [regression] the entry keeps its two runtime exports (valid)
    Given the entry
    When it is loaded
    Then its runtime exports are exactly DEFAULT_KEY_PARAM and migrateCacheRule
    And DEFAULT_KEY_PARAM is "k"

  Scenario: [MC-02] each module exports its own names and the entry passes the key name on (valid)
    Given the entry and the four modules
    When they are loaded
    Then each of the four modules exists and each file exports exactly the runtime names of its row
    And the entry's DEFAULT_KEY_PARAM has the value of the one of memo-call.ts
    And the entry depends on memo-call.ts and declares no DEFAULT_KEY_PARAM of its own

  Scenario: [MC-03] the entry and its four modules stay within 400 lines (valid)
    Given a line count that includes a last line without a newline
    Then a text of 401 lines counts 401 with and without the final newline, one of 400 lines counts 400 and an empty text 0
    And each of the four modules exists
    And neither the entry nor any of the four modules has more than 400 lines

  Scenario: [MC-04] no extracted module depends on the entry (invalid)
    Given the files a module depends on, resolved as TypeScript resolves them with the options of packages/lint/tsconfig.lib.json
    Then a module of the folder migrate-cache that holds only one of the following depends on exactly the entry:
      a type import of "../migrate-cache.js", a value import of "../migrate-cache.ts", a re-export, a type re-export,
      a namespace re-export, a type namespace re-export, a dynamic import, a dynamic import written as a template
      literal, one whose literal has an angle-bracket type assertion, one with a non-null mark, one whose literal
      stands in parentheses with "satisfies" and "as", and the type of an "import()"
    And each of the four modules exists
    And none of them depends on the entry
