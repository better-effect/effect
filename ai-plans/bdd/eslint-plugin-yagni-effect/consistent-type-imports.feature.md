# yagni-effect/consistent-type-imports

Enforcer rule. Type-only imports must use a top-level `import type { ... }` declaration (README hard rule: `import type` for type-only imports, top-level style, no inline `type` specifiers). Because the fix is purely syntactic, "type-only" is decided from how the binding is used in this file.

Rule contract:
- Message ids: `typeOverValue` (a specifier or whole declaration is only used in type positions and should be imported with `import type`), `inlineType` (an inline `type` specifier inside a value import should be lifted into a separate `import type` declaration).
- Option `fixStyle`: only `'separate-type-imports'` (exported default constant `DEFAULT_FIX_STYLE`), the sole supported value; `'inline-type-imports'` is rejected by the options schema.
- A binding is type-only when none of its references is in a value position: references in type annotations, `typeof` queries excluded (they are value references), `implements` clauses, `as`/`satisfies` type positions, generic arguments, and `import(...)` types count as type positions. References in `extends` of a class, calls, `new`, JSX, `export { x }` value re-exports, and decorators count as value usage. A binding with no references is left alone (unused imports are not this rule's concern).
- Fix: all-type-only declaration becomes `import type { ... } from 'm';`; mixed declaration is split into an `import type { ... }` line first and the value import second, same module string and quote style; inline `type` specifiers are lifted into the type declaration. Default and namespace imports: a type-only default import becomes `import type Name from 'm';` (namespace import is left to no-wildcard-import). Side-effect imports and already top-level type imports are untouched.
- `emitDecoratorMetadata`: decorator metadata makes type references runtime-relevant; the rule does not special-case it (documented limitation: disable the rule or use `// eslint-disable` where metadata is emitted).
- Syntax-only; identical on oxlint, ESLint and rslint.

```gherkin
@rule:consistent-type-imports @enforcer
Feature: yagni-effect/consistent-type-imports

  Background:
    Given the rule "yagni-effect/consistent-type-imports" is enabled at severity error
    And the file under lint is "src/sample.ts"
    And the host is any of oxlint, ESLint or rslint

  @fix:auto @rule:consistent-type-imports @enforcer
  Scenario: all specifiers type-only
    Given the source
      """ts
      import { Op } from '@better-effect/core';
      let o: Op<number>
      """
    When the rule runs with --fix
    Then it reports typeOverValue at 1:1
    And the output is
      """ts
      import type { Op } from '@better-effect/core';
      let o: Op<number>
      """

  @fix:auto @rule:consistent-type-imports @enforcer
  Scenario: mixed specifiers are split
    Given the source
      """ts
      import { op, Op } from '@better-effect/core';
      let o: Op<number> = op()(async () => 1)
      """
    When the rule runs with --fix
    Then the output is
      """ts
      import type { Op } from '@better-effect/core';
      import { op } from '@better-effect/core';
      let o: Op<number> = op()(async () => 1)
      """

  @fix:auto @rule:consistent-type-imports @enforcer
  Scenario: inline type specifiers are lifted to a top-level import type
    Given the source
      """ts
      import { type Op, op } from '@better-effect/core';
      op()
      """
    When the rule runs with --fix
    Then it reports inlineType at 1:10
    And the output is
      """ts
      import type { Op } from '@better-effect/core';
      import { op } from '@better-effect/core';
      op()
      """

  @fix:auto @rule:consistent-type-imports @enforcer
  Scenario: every inline type specifier makes the declaration a plain import type
    Given the source
      """ts
      import { type Op, type Result } from '@better-effect/core';
      """
    When the rule runs with --fix
    Then the output is
      """ts
      import type { Op, Result } from '@better-effect/core';
      """

  @fix:none @rule:consistent-type-imports @enforcer
  Scenario: value use is accepted
    Given the source
      """ts
      import { op } from '@better-effect/core';
      op()
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:consistent-type-imports @enforcer
  Scenario: a class used in extends and as a type is a value import
    Given the source
      """ts
      import { Base } from './base.ts';
      class A extends Base {}
      let b: Base
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:consistent-type-imports @enforcer
  Scenario: typeof query counts as value use
    Given the source
      """ts
      import { config } from './config.ts';
      type C = typeof config
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:consistent-type-imports @enforcer
  Scenario: unused import and side-effect import are left alone
    Given the source
      """ts
      import { unused } from './x.ts';
      import './polyfill.ts';
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:consistent-type-imports @enforcer
  Scenario: already a top-level type import
    Given the source
      """ts
      import type { Op } from '@better-effect/core';
      let o: Op<number>
      """
    When the rule runs
    Then it reports nothing

  @fix:auto @rule:consistent-type-imports @enforcer
  Scenario: type-only default import
    Given the source
      """ts
      import Cfg from './cfg.ts';
      let c: Cfg
      """
    When the rule runs with --fix
    Then the output is
      """ts
      import type Cfg from './cfg.ts';
      let c: Cfg
      """

  @fix:auto @rule:consistent-type-imports @enforcer
  Scenario: comments and quote style survive the split
    Given the source
      """ts
      // deps
      import { op, Op } from "@better-effect/core"; // core
      let o: Op<1> = op()(async () => 1)
      """
    When the rule runs with --fix
    Then the output is
      """ts
      // deps
      import type { Op } from "@better-effect/core";
      import { op } from "@better-effect/core"; // core
      let o: Op<1> = op()(async () => 1)
      """

  @fix:none @rule:consistent-type-imports @enforcer
  Scenario: unsupported fixStyle is rejected by the options schema
    Given the rule option { fixStyle: 'inline-type-imports' }
    When the rule is configured
    Then the options schema validation fails and no lint run happens

  @fix:none @rule:consistent-type-imports @enforcer
  Scenario: emitDecoratorMetadata is not special-cased
    Given the source
      """ts
      import { Service } from './service.ts';
      class C { constructor(private s: Service) {} }
      """
    When the rule runs with --fix
    Then Service is treated as type-only and rewritten to import type
    And the documented limitation applies: projects emitting decorator metadata disable this rule for such files

  @fix:auto @rule:consistent-type-imports @enforcer
  Scenario: Same output in oxlint, ESLint and rslint
    Given the source of "mixed specifiers are split"
    When --fix runs in each of the three hosts
    Then the three outputs are byte-identical

  @fix:auto @rule:consistent-type-imports @enforcer
  Scenario: Idempotent second pass
    Given the output of "mixed specifiers are split"
    When the rule runs again with --fix
    Then it reports nothing and the text is unchanged
```
