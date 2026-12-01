# yagni-effect/explicit-return-type

Enforcer rule. Exported functions and exported arrow-function constants must declare their return type, so the public surface of a migrated module does not depend on inference. Code under check follows `docs/architecture/phase2/core.d.ts` (an op factory returns `Op<A, E, R>`).

Phase 3 (T-785): catalogue row `explicit-return-type` (not one of the 51; opt-in, not in `recommended`, severity warn in the catalogue, scenarios below run it at error). Needs: syntax (typed suggestion on top). Fix: suggestion (typed only). Only the op-factory recogniser changed: `airlock(...)` factories replace `fromPromise` (DL-29, dropped from core).

Message texts (catalogue, "what is wrong. Fix: how"):
- `missingReturnType`: "An exported function has no declared return type. Fix: declare the return type of this exported function."
- `addReturnType` (suggestion description): "The return type is inferred only. Fix: add the inferred return type."

Rule contract:
- Message id `missingReturnType` (one per offending function, reported on the function name, or on the variable name for an arrow constant).
- Suggestion id `addReturnType` exists only in typed mode (type information present); it inserts `: <printed type>` before the body or arrow. No auto fix (`@fix:none` for the report, `@fix:suggest` for the typed suggestion).
- Option `onlyOps` (boolean, default `false`, exported default constant `DEFAULT_ONLY_OPS`). When true, only functions whose body (or expression body) is a call to `op<...>()(...)`, `airlock(...)(...)` or another core combinator call (syntax test on the callee name imported from `@better-effect/core`) are checked.
- Checked: `export function f`, `export default function`, `export const f = () => ...` / `function` expression, `export default () => ...`, and names later exported through `export { f }` when declared in the same file. Not checked: non-exported functions, `declare function`, overload signatures without body, functions that already carry a return type annotation (including `: void`, `: never`, `: Promise<void>`), constructors, getters.
- Typed mode (`@typed`): enabled only when `parserServices.program` exists (ESLint with typescript-eslint, rslint). Without it the rule still reports (the check is syntactic) but offers no suggestion and never crashes. D-YE-01 and D-YE-11: only `TypeChecker` calls, `typescript` never imported at runtime.
- Host notes: oxlint has no type information (oxc#19962), so it reports without suggestions; ESLint and rslint with a type-aware parser add the suggestion. Report positions are identical on all three hosts.

```gherkin
@rule:explicit-return-type @enforcer
Feature: yagni-effect/explicit-return-type

  Background:
    Given the rule "yagni-effect/explicit-return-type" is enabled at severity error
    And the file under lint is "src/sample.ts"
    And the host is any of oxlint, ESLint or rslint unless a scenario says otherwise

  @fix:none @rule:explicit-return-type @enforcer @phase3 @catalogue:explicit-return-type
  Scenario: annotated exported function is accepted
    Given the source
      """ts
      export function f(): number { return 1 }
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:explicit-return-type @enforcer @phase3 @catalogue:explicit-return-type
  Scenario: unannotated exported arrow constant is reported
    Given the source
      """ts
      export const g = () => 1
      """
    When the rule runs
    Then it reports missingReturnType at 1:14
    And no autofix is offered

  @fix:none @rule:explicit-return-type @enforcer @phase3 @catalogue:explicit-return-type
  Scenario: unannotated exported function declaration is reported on its name
    Given the source
      """ts
      export function h(a: number) {
        return a + 1
      }
      """
    When the rule runs
    Then it reports missingReturnType at 1:17

  @fix:none @rule:explicit-return-type @enforcer @phase3 @catalogue:explicit-return-type
  Scenario: onlyOps ignores functions that are not op factories
    Given the rule option { onlyOps: true }
    And the source
      """ts
      export const g = () => 1
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:explicit-return-type @enforcer @phase3 @catalogue:explicit-return-type
  Scenario: onlyOps catches an exported op factory
    Given the rule option { onlyOps: true }
    And the source
      """ts
      import { op } from '@better-effect/core';
      export const load = (id: string) => op()(async () => id)
      """
    When the rule runs
    Then it reports missingReturnType at 2:14

  @fix:none @rule:explicit-return-type @enforcer @phase3 @catalogue:explicit-return-type @DL-29
  Scenario: onlyOps catches an inline airlock factory
    Given the rule option { onlyOps: true }
    And the source
      """ts
      import { airlock } from '@better-effect/core';
      declare function readText(url: string, signal: AbortSignal): Promise<string>;
      export function fetchText(url: string) {
        return airlock({ classify: (e: unknown) => String(e) })((signal) => readText(url, signal));
      }
      """
    When the rule runs
    Then it reports missingReturnType at 3:17
    And no autofix is offered

  @fix:none @rule:explicit-return-type @enforcer @phase3 @catalogue:explicit-return-type @DL-29
  Scenario: onlyOps catches a factory that calls an airlock wrapper constant of the same file
    Given the rule option { onlyOps: true }
    And the source
      """ts
      import { airlock } from '@better-effect/core';
      declare function fetchRow(id: string, signal: AbortSignal): Promise<string>;
      export const db = airlock({ classify: (e: unknown) => String(e) });
      export const query = (id: string) => db((signal) => fetchRow(id, signal));
      """
    When the rule runs
    Then it reports missingReturnType at 4:14
    And the constant "db" is not reported: it is an airlock wrapper, not a function

  @fix:none @rule:explicit-return-type @enforcer @phase3 @catalogue:explicit-return-type @DL-29
  Scenario: onlyOps catches a block body whose returned expression is an op call
    Given the rule option { onlyOps: true }
    And the source
      """ts
      import { op } from '@better-effect/core';
      export function plain(id: string) {
        if (id === '') {
          return op()(async () => '');
        }
        return op()(async () => id);
      }
      """
    When the rule runs
    Then it reports missingReturnType at 2:17
    And it reports once for the function, not once per return statement

  @fix:none @rule:explicit-return-type @enforcer @phase3 @catalogue:explicit-return-type @DL-29
  Scenario: valid under onlyOps, an exported function returning a plain Promise is not an op factory
    Given the rule option { onlyOps: true }
    And the source
      """ts
      export async function load(url: string) {
        return fetch(url);
      }
      export const later = (url: string) => fetch(url);
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:explicit-return-type @enforcer @phase3 @catalogue:explicit-return-type @DL-29
  Scenario: valid under onlyOps, fromPromise is no longer recognised and a same-named function of another library is ignored
    Given the rule option { onlyOps: true }
    And the source
      """ts
      import { fromPromise } from 'some-other-lib';
      export const t = (u: string) => fromPromise(() => u);
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:explicit-return-type @enforcer @phase3 @catalogue:explicit-return-type
  Scenario: non-exported functions are ignored
    Given the source
      """ts
      const h = () => 1
      function k() { return 2 }
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:explicit-return-type @enforcer @phase3 @catalogue:explicit-return-type
  Scenario: name exported later is checked as an export
    Given the source
      """ts
      const h = () => 1
      export { h }
      """
    When the rule runs
    Then it reports missingReturnType at 1:7

  @fix:none @rule:explicit-return-type @enforcer @phase3 @catalogue:explicit-return-type
  Scenario: ambient declarations and overload signatures are not checked
    Given the source
      """ts
      export declare function d(): void
      export function o(a: string): string
      export function o(a: number): number
      export function o(a: string | number): string | number { return a }
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:explicit-return-type @enforcer @phase3 @catalogue:explicit-return-type
  Scenario: nested functions inside an exported function are not checked
    Given the source
      """ts
      export function outer(): number {
        const inner = () => 1
        return inner()
      }
      """
    When the rule runs
    Then it reports nothing

  @fix:suggest @typed @rule:explicit-return-type @enforcer @phase3 @catalogue:explicit-return-type @D-YE-01 @D-YE-11
  Scenario: typed mode suggests the inferred return type
    Given type information is available (ESLint with a type-aware parser, or rslint)
    And the source
      """ts
      import { op } from '@better-effect/core';
      import type { Op } from '@better-effect/core';
      export const load = (id: string) => op()(async () => id)
      """
    When the rule runs
    Then it reports missingReturnType at 3:14
    And it offers suggestion addReturnType
    And applying the suggestion gives
      """ts
      import { op } from '@better-effect/core';
      import type { Op } from '@better-effect/core';
      export const load = (id: string): Op<string, never, {}> => op()(async () => id)
      """
    And comments and spacing outside the inserted annotation are unchanged

  @fix:suggest @typed @rule:explicit-return-type @enforcer @phase3 @catalogue:explicit-return-type @D-YE-01 @D-YE-11
  Scenario: typed suggestion on a function declaration with a block body
    Given type information is available
    And the source
      """ts
      export function count(xs: string[]) {
        return xs.length
      }
      """
    When the rule runs
    Then it reports missingReturnType at 1:17
    And applying suggestion addReturnType gives
      """ts
      export function count(xs: string[]): number {
        return xs.length
      }
      """

  @fix:none @typed @rule:explicit-return-type @enforcer @phase3 @catalogue:explicit-return-type @D-YE-01 @D-YE-11
  Scenario: typed suggestions appear only when type information exists
    Given the host is oxlint (no parserServices.program)
    And the source
      """ts
      export const g = () => 1
      """
    When the rule runs
    Then it reports missingReturnType at 1:14
    And it offers no suggestion
    And it does not crash

  @fix:none @rule:explicit-return-type @enforcer @phase3 @catalogue:explicit-return-type
  Scenario: Same output in oxlint, ESLint and rslint
    Given the source
      """ts
      export const g = () => 1
      export function h() { return 2 }
      """
    When the rule runs in each of the three hosts without type information
    Then every host reports missingReturnType at 1:14 and 2:17 with the same message text

  @fix:none @rule:explicit-return-type @enforcer @phase3 @catalogue:explicit-return-type
  Scenario: Idempotent second pass
    Given the typed suggestion of "load" was applied once
    When the rule runs again on the output
    Then it reports nothing and applies nothing
```
