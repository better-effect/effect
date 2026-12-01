# yagni-effect/no-wildcard-import

Enforcer rule. Namespace imports (`import * as ns from '...'`) are forbidden (README hard rule). The rule rewrites them to named imports when every use of the namespace is a plain member access, and reports without a fix otherwise.

Rule contract:
- Message id `wildcardImport`, reported on the import declaration (the namespace specifier). One report per declaration.
- Option `allow` (string array of module specifiers, default exported constant `DEFAULT_ALLOW = []`): exempt modules.
- Autofix is offered only when safe: all references of the namespace binding are `ns.name` (non-computed, non-optional member reads or type references `ns.Name` in type positions), none is used as a bare value, in a computed access, in `typeof ns`, in a re-export, or in a shadowed scope; and no collision exists between the new local names and any existing binding or between names introduced from two namespace members. Value-only members go to `import { a, b }`, type-only members to a separate `import type { T }` line; a member used both ways is imported as a value (named import covers types). Member names are kept (no aliasing); a collision means no fix.
- All references are rewritten in the same fix (member expressions and qualified type names replaced by the bare name). Comments, blank lines and the quote style of the module string are preserved. Existing named import from the same module is not merged (one declaration replaced by one or two).
- A namespace import with zero references is reported with no fix (unused import cleanup belongs to other tools).
- Syntax-only; identical on oxlint, ESLint and rslint.

```gherkin
@rule:no-wildcard-import @enforcer
Feature: yagni-effect/no-wildcard-import

  Background:
    Given the rule "yagni-effect/no-wildcard-import" is enabled at severity error
    And the file under lint is "src/sample.ts"
    And the host is any of oxlint, ESLint or rslint

  @fix:auto @rule:no-wildcard-import @enforcer
  Scenario: members only
    Given the source
      """ts
      import * as path from 'node:path';
      path.join(a, b);
      path.sep
      """
    When the rule runs with --fix
    Then it reports wildcardImport at 1:1
    And the output is
      """ts
      import { join, sep } from 'node:path';
      join(a, b);
      sep
      """

  @fix:none @rule:no-wildcard-import @enforcer
  Scenario: namespace used as a value
    Given the source
      """ts
      import * as m from './m.ts';
      register(m)
      """
    When the rule runs with --fix
    Then it reports wildcardImport at 1:1
    And the text is unchanged

  @fix:none @rule:no-wildcard-import @enforcer
  Scenario: collision with a local name
    Given the source
      """ts
      import * as p from 'node:path';
      const join = 1;
      p.join()
      """
    When the rule runs with --fix
    Then it reports wildcardImport at 1:1
    And the text is unchanged

  @fix:auto @rule:no-wildcard-import @enforcer
  Scenario: type-only uses produce import type
    Given the source
      """ts
      import * as T from './types.ts';
      let x: T.User
      """
    When the rule runs with --fix
    Then the output is
      """ts
      import type { User } from './types.ts';
      let x: User
      """

  @fix:auto @rule:no-wildcard-import @enforcer
  Scenario: mixed value and type members give two declarations
    Given the source
      """ts
      import * as core from '@better-effect/core';
      export const o: core.Op<number> = core.op()(async () => 1)
      """
    When the rule runs with --fix
    Then the output is
      """ts
      import { op } from '@better-effect/core';
      import type { Op } from '@better-effect/core';
      export const o: Op<number> = op()(async () => 1)
      """

  @fix:none @rule:no-wildcard-import @enforcer
  Scenario: allow-listed specifier
    Given the rule option { allow: ['effect'] }
    And the source
      """ts
      import * as Effect from 'effect';
      Effect.succeed(1)
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-wildcard-import @enforcer
  Scenario: computed member access
    Given the source
      """ts
      import * as ns from './ns.ts';
      ns[key]
      """
    When the rule runs with --fix
    Then it reports wildcardImport at 1:1
    And the text is unchanged

  @fix:none @rule:no-wildcard-import @enforcer
  Scenario: namespace never referenced
    Given the source
      """ts
      import * as unused from './x.ts';
      """
    When the rule runs with --fix
    Then it reports wildcardImport at 1:1
    And the text is unchanged

  @fix:none @rule:no-wildcard-import @enforcer
  Scenario: two namespaces that would introduce the same name
    Given the source
      """ts
      import * as a from './a.ts';
      import * as b from './b.ts';
      a.load(); b.load()
      """
    When the rule runs with --fix
    Then it reports wildcardImport twice and applies no fix to either declaration

  @fix:none @rule:no-wildcard-import @enforcer
  Scenario: namespace shadowed in an inner scope
    Given the source
      """ts
      import * as p from 'node:path';
      function f(p: string) { return p.length }
      p.join(a)
      """
    When the rule runs with --fix
    Then the output is
      """ts
      import { join } from 'node:path';
      function f(p: string) { return p.length }
      join(a)
      """
    And the shadowed "p.length" is untouched

  @fix:auto @rule:no-wildcard-import @enforcer
  Scenario: comments and quote style are preserved
    Given the source
      """ts
      // paths
      import * as path from "node:path"; // trailing
      path.join(a)
      """
    When the rule runs with --fix
    Then the output is
      """ts
      // paths
      import { join } from "node:path"; // trailing
      join(a)
      """

  @fix:auto @rule:no-wildcard-import @enforcer
  Scenario: Same output in oxlint, ESLint and rslint
    Given the source of "members only"
    When --fix runs in each of the three hosts
    Then the three outputs are byte-identical

  @fix:auto @rule:no-wildcard-import @enforcer
  Scenario: Idempotent second pass
    Given the output of "members only"
    When the rule runs again with --fix
    Then it reports nothing and the text is unchanged
```
