Feature: repair resolves a core callee where it is called, through namespaces, and never from a missing name (T-1379)
  As the repair stage of the migration CLI, which asks lint's `callSpecOf` what a `use(...)` argument declares
  I want a core callee recognised by the binding it has at its call site: a core namespace member counts, a parameter
    or local that shadows a core import does not, and a name the parser had to make up is no name at all
  So that repair gives the lint rules' answer (or none) instead of an inert `typeof core.all`, the wrong op's spec,
    or type text that does not parse

  Background:
    Given the end-to-end cases run the repair loop over a real project with the workspace core linked
    And `deliver(t)` is an op with errors `Boom` and deps `{ db: Db }`, `Logged` an op type with errors `Bang` and
      deps `{ log: Log }`, and every enclosing op starts without a spec

  @T-1379
  Scenario: a member of a core namespace import is the core export (valid)
    Given `import * as core from '@better-effect/core'` (or `@better-effect/kit`)
    When the callee `core.all` is resolved, read from the source or built by hand
    Then it is `all`
    And `callSpecOf` reads `use(core.all([deliver()]))` through the query of `deliver`, with no `typeof core.all`

  @T-1379
  Scenario: repair writes the operand query for a namespace combinator (valid)
    Given `use(core.all(targets.map((target) => deliver(target))))` and
      `use(core.recover(deliver(target), { Boom: () => 'fallback' }))` with `op` imported by name
    When repair runs
    Then the `all` spec names the `Op<unknown, ...deliver...>` query and the `recover` spec says
      `deps: Deps<ReturnType<typeof deliver>>`
    And the text names no `typeof core.`, nothing remains, the exit code is 0 and a consumer pins errors `Boom` /
      deps `{ db: Db }` and errors `never` / deps `{ db: Db }`
    And a second repair changes nothing

  @T-1379
  Scenario: an unshadowed core import still resolves at its call site (valid)
    Given `recover as rescue` and `all` imported from core, called inside nested functions that bind other names
    When the callees are resolved at their call sites
    Then `rescue` is `recover` and `all` is `all`

  @T-1379
  Scenario: a parameter or local that shadows a core import is an ordinary function (invalid)
    Given the file imports `all` and `recover as rescue` from core and `* as core`
    And a parameter `rescue`, a local const `all`, a parameter `core`, a catch binding `all` and a nested function
      declaration `rescue` shadow them where they are called
    When the callees are resolved at their call sites
    Then none is a core export
    And a record of the same name built by hand (no call site) still has the file-level answer

  @T-1379
  Scenario: repair reads a shadowing callee as an ordinary call (invalid)
    Given `use(rescue(deliver(target), {}))` where `rescue` is a parameter returning `Logged`,
      `use(all([target]))` where `all` is a local const returning `Logged`, `use(core.all([target]))` where `core` is a
      parameter, and the unshadowed `use(all(targets.map((target) => deliver(target))))`
    When repair runs
    Then the shadowed sites get `ErrorOf/Deps<ReturnType<typeof rescue>>`, `<ReturnType<typeof all>>` and
      `<ReturnType<typeof core.all>>`, never the `deliver` query
    And the unshadowed site still gets the `deliver` query
    And nothing remains, the exit code is 0 and a consumer pins errors `Bang` / deps `{ log: Log }` for every
      shadowed site

  @T-1379
  Scenario: look-alikes of a core namespace member are not core (invalid)
    Given a computed `core['all']`, a deeper `core.x.all`, a type-only `import type * as core`, a namespace import of
      `effect`, a named (not namespace) import `core`, and a namespace member whose property is not an identifier
    When each callee is resolved
    Then each answer is undefined

  @T-1379
  Scenario: a missing name becomes `Unsupported` (exceptional)
    Given the malformed `use(f.)`, `use(core.)` and `use(deliver.(target))`
    When the arguments are converted
    Then the missing property is a record of type `Unsupported`
    And `callSpecOf` gives no answer, so no type text such as `typeof f.` is produced

  @T-1379
  Scenario: repair writes no type text from a missing name (exceptional)
    Given `use(deliver.(target))` next to a well-formed site
    When repair runs with the real compiler
    Then the file is unchanged, the syntax error remains and the exit code is 3
    When repair runs with a compiler that still reports `use: error not declared: Boom` at the malformed site
    Then the spec gets the tag `Boom` from the message and the text names no `typeof deliver.`

  @T-1379
  Scenario: a node with no position in the file keeps the file-level answer (exceptional)
    Given an identifier `rescue` built by the TypeScript factory and converted by the view
    When the callee is resolved against a file importing `recover as rescue`
    Then it is `recover`

Unit tests are generated from this BDD description.
