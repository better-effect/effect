# Feature: a core name that the file already declares is imported under an alias (T-1337)

Specs: `packages/lint/test/rules/migrate-import-name-clash.spec.ts`, `packages/lint/test/kit/emitted-names.spec.ts`, `packages/cli/test/codemod-import-name-clash.spec.ts`; parity fixture `tools/fixtures/lint-parity/migrate/{src,expected}/import-name-clash.ts`. Unit tests are generated from this description.

```gherkin
Feature: a core name that the file already declares is imported under an alias (T-1337, found by T-852 run 2)
  As the migration codemod
  I want every call a fixer writes for a better-effect function to use a name the file does not already use
  So that a local `run`, `unwrap` or `map` is never shadowed or called by accident

  Background:
    Given the file src/sample.ts
    And the alias of a core name `x` is `xOp` (`xOp2`, `xOp3`, ... when that is taken as well)

  Scenario: a local run does not capture the emitted run
    Given a file that declares `const run = (n) => Effect.runPromise(double(n))`
    When migrate-run fixes it
    Then the body calls `runOp(double(n), {}).then(unwrap)` and the local `run` is not called

  Scenario: unwrap that the file declares is aliased too
    Given the file also declares its own `unwrap`
    Then the emitted calls are `runOp` and `.then(unwrapOp)`

  Scenario: the alias is already taken
    Given the file declares `run` and `runOp`
    Then the emitted run is `runOp2`

  Scenario: an existing import of the core export under another name is reused
    Given the file imports `run as runOp` from @better-effect/core and declares `run`
    Then migrate-run writes `runOp` and migrate-imports adds nothing

  Scenario: a parameter named run elsewhere in the file counts (exceptional)
    Given a nested function that takes a parameter `run`
    Then the emitted run is `runOp` in the whole file

  Scenario: migrate-imports imports the alias
    Given a file that declares `run` and calls the unbound `runOp`
    Then it adds `import { run as runOp } from '@better-effect/core'`, or merges `run as runOp` into the existing core declaration

  Scenario: the alias of a name that is not a core value is not imported (invalid)
    Given an unbound `ResultOp`, `fooOp` or `OpOp`
    Then migrate-imports reports nothing

  Scenario: the migrated file runs (real codemod)
    Given a file whose local `run` wraps `Effect.runPromise`
    When the codemod runs and the migrated file is executed
    Then it prints the result of the op and exits 0, with no stack overflow

  Scenario: the helper decides the name once per file
    Given emittedName and aliasBase
    Then a free name is returned as it is, a declared one gets the alias, an imported one its local name, and aliasBase reverses the alias

Unit tests are generated from this BDD description.
```
