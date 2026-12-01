# yagni-effect/no-wildcard-export

Enforcer rule. `export * from '...'` is forbidden (README hard rule): re-exports are named, so the public surface is explicit.

Rule contract:
- Message id `wildcardExport`, reported on the export declaration (including `export * as ns from ...`). No options.
- Syntax mode (no type information): report only, `@fix:none`.
- Typed mode (`@typed`, `parserServices.program` present): the rule resolves the target module through the TypeChecker (`getSymbolAtLocation` on the module specifier, `getExportsOfModule`) and, when it resolves, fixes `export * from 'm'` into `export { a, b } from 'm';` for value exports and `export type { T, U } from 'm';` for type-only exports, names sorted alphabetically, `default` excluded (a star export never re-exports it). The two declarations replace the original, comments preserved, quote style kept. The module having no exports at all gives `export {} from 'm';`.
- `export * as ns from 'm'`: reported; no fix in any mode, because a named re-export cannot express a namespace object (author must restructure).
- Unresolvable module, or a module whose exports cannot be enumerated: reported, no fix. Never crashes.
- This is a decision-bearing rule for hosts: D-YE-01 says type information only adds fixes in typed hosts, so typed output may differ between oxlint (report only) and ESLint or rslint (fix); this is by design and documented. D-YE-11: only `TypeChecker` calls, no runtime import of `typescript`.

```gherkin
@rule:no-wildcard-export @enforcer @D-YE-01 @D-YE-11
Feature: yagni-effect/no-wildcard-export

  Background:
    Given the rule "yagni-effect/no-wildcard-export" is enabled at severity error
    And the file under lint is "src/sample.ts"
    And "src/op.ts" exports the values op and run and the types Op and RunArgs

  @fix:none @rule:no-wildcard-export @enforcer
  Scenario: syntax mode reports only
    Given no type information is available (oxlint, or ESLint with the default parser)
    And the source
      """ts
      export * from './op.ts'
      """
    When the rule runs with --fix
    Then it reports wildcardExport at 1:1
    And the text is unchanged

  @fix:auto @typed @rule:no-wildcard-export @enforcer @D-YE-01 @D-YE-11
  Scenario: typed mode expands to named re-exports
    Given type information is available (ESLint with a type-aware parser, or rslint)
    And the source
      """ts
      export * from './op.ts'
      """
    When the rule runs with --fix
    Then the output is
      """ts
      export { op, run } from './op.ts';
      export type { Op, RunArgs } from './op.ts';
      """

  @fix:none @rule:no-wildcard-export @enforcer
  Scenario: namespace re-export has no fix
    Given type information is available
    And the source
      """ts
      export * as core from './core.ts'
      """
    When the rule runs with --fix
    Then it reports wildcardExport at 1:1
    And the text is unchanged

  @fix:none @rule:no-wildcard-export @enforcer
  Scenario: named re-exports are accepted
    Given the source
      """ts
      export { a } from './a.ts'
      export type { B } from './b.ts'
      """
    When the rule runs
    Then it reports nothing

  @fix:none @typed @rule:no-wildcard-export @enforcer @D-YE-01 @D-YE-11
  Scenario: unresolvable module is reported without fix
    Given type information is available
    And the source
      """ts
      export * from 'missing'
      """
    When the rule runs with --fix
    Then it reports wildcardExport at 1:1
    And the text is unchanged
    And no error is thrown

  @fix:auto @typed @rule:no-wildcard-export @enforcer @D-YE-01 @D-YE-11
  Scenario: default export is not re-exported by a star export
    Given "src/mixed.ts" exports the value a and a default export
    And the source
      """ts
      export * from './mixed.ts'
      """
    When the rule runs with --fix in typed mode
    Then the output is
      """ts
      export { a } from './mixed.ts';
      """

  @fix:auto @typed @rule:no-wildcard-export @enforcer @D-YE-01 @D-YE-11
  Scenario: module with only types gives only an export type line
    Given "src/types.ts" exports only the types User and Id
    And the source
      """ts
      export * from './types.ts'
      """
    When the rule runs with --fix in typed mode
    Then the output is
      """ts
      export type { Id, User } from './types.ts';
      """

  @fix:auto @typed @rule:no-wildcard-export @enforcer @D-YE-01 @D-YE-11
  Scenario: surrounding code, comments and quote style are preserved
    Given type information is available
    And the source
      """ts
      // public api
      export * from "./op.ts"; // keep
      export const x = 1
      """
    When the rule runs with --fix
    Then the output is
      """ts
      // public api
      export { op, run } from "./op.ts";
      export type { Op, RunArgs } from "./op.ts"; // keep
      export const x = 1
      """

  @fix:none @typed @rule:no-wildcard-export @enforcer @D-YE-01 @D-YE-11
  Scenario: Typed suggestions appear only when type information exists
    Given the host is oxlint
    And the source "export * from './op.ts'"
    When the rule runs
    Then it reports wildcardExport and offers no fix and does not crash
    When the host is ESLint with a type-aware parser
    Then the same report carries the expansion fix

  @fix:none @rule:no-wildcard-export @enforcer
  Scenario: Same output in oxlint, ESLint and rslint
    Given no type information is available in any host
    When the rule runs on "export * from './op.ts'" in each of the three hosts
    Then each host reports wildcardExport at 1:1 with identical text and no fix

  @fix:auto @typed @rule:no-wildcard-export @enforcer @D-YE-01 @D-YE-11
  Scenario: Idempotent second pass
    Given the output of the typed expansion
    When the rule runs again with --fix
    Then it reports nothing and the text is unchanged
```
