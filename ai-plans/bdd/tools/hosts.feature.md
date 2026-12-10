Feature: Lint hosts enforce the better-effect hard-rule bans
  Every TypeScript file in the workspace is linted by oxlint, rslint and eslint.
  Each host must report each banned construct, and must stay silent on code that follows the rules.

  Scenario: [LH-01] export-star re-export is reported by every host
    Given the fixture "violations/export-all.ts" containing "export * from"
    When oxlint, rslint and eslint lint the violations folder with the root configs
    Then oxlint reports "local(no-export-all)"
    And rslint reports "no-restricted-syntax"
    And eslint reports "no-restricted-syntax"

  Scenario: [LH-02] namespace import is reported by every host
    Given the fixture "violations/namespace-import.ts" containing "import * as"
    Then oxlint reports "import(no-namespace)", rslint reports "import/no-namespace", eslint reports "no-restricted-syntax"

  Scenario: [LH-03] inline type specifier is reported by every host
    Given the fixture "violations/inline-type-specifier.ts" containing "import { type X, y }"
    Then oxlint reports "import(consistent-type-specifier-style)", rslint reports "import/consistent-type-specifier-style", eslint reports "no-restricted-syntax"

  Scenario: [LH-04] value import used only as a type is reported by every host
    Given the fixture "violations/value-import-of-type.ts" importing a type without "import type"
    Then oxlint reports "typescript(consistent-type-imports)", rslint and eslint report "@typescript-eslint/consistent-type-imports"

  Scenario: [LH-05] explicit any is reported by every host
    Given the fixture "violations/explicit-any.ts" annotating a value with "any"
    Then oxlint reports "typescript(no-explicit-any)", rslint and eslint report "@typescript-eslint/no-explicit-any"

  Scenario: [LH-06] non-null assertion is reported by every host
    Given the fixture "violations/non-null-assertion.ts" using a postfix "!"
    Then oxlint reports "typescript(no-non-null-assertion)", rslint and eslint report "@typescript-eslint/no-non-null-assertion"

  Scenario: [LH-07] code that follows the rules passes every host
    Given the fixtures in "clean/" using named re-exports, top-level "import type", "unknown" with narrowing, explicit guards and timers that receive a function ("clean/deferred-call.ts")
    When each host lints the clean folder
    Then each host exits 0 and reports no diagnostics

  Scenario: [LH-08] a host that cannot load its config fails loudly
    Given a non-existent config path passed to each host
    When the host runs on the clean folder
    Then the host exits with a non-zero code

  Scenario: [LH-09] direct eval is reported by every host (QG-02, DL-20)
    Given the fixture "violations/eval-call.ts" calling "eval(source)"
    When oxlint, rslint and eslint lint the violations folder with the root configs
    Then oxlint reports "eslint(no-eval)", rslint and eslint report "no-eval"

  Scenario: [LH-10] Function constructor is reported by every host (QG-02, DL-20)
    Given the fixture "violations/function-constructor.ts" calling "new Function('input', body)"
    When oxlint, rslint and eslint lint the violations folder with the root configs
    Then oxlint reports "eslint(no-new-func)", rslint and eslint report "no-new-func"

  Scenario: [LH-11] string handler of setTimeout is reported by every host (QG-02, DL-20)
    Given the fixture "violations/implied-eval.ts" calling "setTimeout('globalThis.tick()', 10)"
    When oxlint, rslint and eslint lint the violations folder with the root configs
    Then oxlint reports "eslint(no-implied-eval)", rslint and eslint report "@typescript-eslint/no-implied-eval"

  Scenario: [LH-12] string handler of setInterval is reported by every host (QG-02, DL-20)
    Given the fixture "violations/implied-eval-interval.ts" calling "setInterval('globalThis.tick()', 10)"
    When oxlint, rslint and eslint lint the violations folder with the root configs
    Then oxlint reports "eslint(no-implied-eval)", rslint and eslint report "@typescript-eslint/no-implied-eval"

  Scenario: [LH-13] string-typed handler of setTimeout is reported by the typed hosts (QG-02, DL-20)
    Given the fixture "violations/implied-eval-variable.ts" calling "setTimeout(code, 10)" where "code" is a string parameter
    When oxlint, rslint and eslint lint the violations folder with the root configs
    Then rslint and eslint report "@typescript-eslint/no-implied-eval"
    And oxlint is not checked, because its rule sees string literals only and the typed hosts run in the same lint targets
