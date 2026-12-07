# @better-effect/no-unannotated-factory

Enforcer rule, backlog batch D (plan row #18, QG-10 guarantee G2, S-wire-02, Q-API-wire-01; task T-952). `wire({ ... })` builds the dependency object from a map of factories; a factory reads the dependencies built before it through its first parameter. The compiler infers the dependency type of a chain of unannotated factories only with effort and, when it fails, prints a long type error far from the cause. Giving the map one anchor type (`satisfies Factories<AppDeps>`, or `wire<AppDeps>(...)`) fixes inference for the whole map. The rule replaces the long error with the one-line remedy.

Rule contract:
- Severity `error` (catalogue row `no-unannotated-factory`; presets `recommended`, `strict`, `migrate-from-effect`). Mode `syntax`: no type information, identical on oxlint, ESLint and rslint. Fix kind `suggestion`: the type name `AppDeps` is a placeholder that must exist, so a person confirms.
- Message id `unannotatedFactory`, reported on the first parameter of the factory (the destructuring pattern or the identifier, not the whole function). Text (catalogue): "A `wire` factory reads its deps without a type annotation, so the compiler cannot infer the chain. Fix: Add `satisfies Factories<AppDeps>` to the map". The fix text is static; with a custom `depsTypeName` it still names `AppDeps` as the example.
- Recognised call: `wire(map)` where `wire` is imported from `@better-effect/wire` (aliases and namespace members followed), with no type arguments, and whose first argument IS an object literal (a map wrapped in `satisfies` or `as`, an identifier or a call result is not an object literal and is not checked). Each property is a factory when its value is an arrow function, a function expression, or the property is a method shorthand. Spread elements and other values are skipped.
- A factory is flagged when its first parameter has no type annotation and is used: an object pattern with at least one property, or an identifier that is read in the body. An unused identifier (`_deps`), an empty pattern, no parameter, and a parameter with any annotation are not flagged. Only the first parameter counts (the second is the factory context).
- Suggestion id `addSatisfies`, text: what "The map has no type that anchors inference of its factories", fix "Add `satisfies Factories<AppDeps>` after the map". It inserts ` satisfies Factories<<depsTypeName>>` directly after the closing brace of the object literal, and is offered only when both hold: a `type` alias or `interface` named `depsTypeName` is declared in the file, and `Factories` is imported as a type from `@better-effect/wire` (`import type { Factories }` or `import { type Factories }`, an alias is used under its local name). Otherwise the report has no suggestion (the output would not compile). Every report of the same map offers the same suggestion.
- Options: `{ depsTypeName?: string }`, default constant `DEFAULT_DEPS_TYPE_NAME = 'AppDeps'`. A non-empty string; no other keys.
- Not reported: `wire<AppDeps>({...})`, a map with `satisfies` or `as`, annotated first parameters, factories that take no parameter, `wire` of another library.

```gherkin
@rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32 @enforcer
Feature: @better-effect/no-unannotated-factory

  Background:
    Given the rule "@better-effect/no-unannotated-factory" is enabled at severity error
    And the file under lint is "src/sample.ts"
    And the host is any of ESLint 10, oxlint or rslint
    And "wire" is imported from "@better-effect/wire"

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: a factory destructures its deps without a type
    Given the source
      """ts
      wire({
        db: () => makePool(),
        repo: ({ db }) => makeRepo(db),
      })
      """
    When the rule runs
    Then it reports unannotatedFactory at 3:10 covering "{ db }"
    And the report has no suggestions
    And the file declares no "AppDeps" and imports no "Factories", so a suggestion would not compile

  @fix:suggest @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: with AppDeps declared and Factories imported the suggestion appends satisfies
    Given "Factories" is imported as a type from "@better-effect/wire"
    And the source
      """ts
      type AppDeps = { db: Pool; repo: Repo }
      wire({
        db: () => makePool(),
        repo: ({ db }) => makeRepo(db),
      })
      """
    When the rule runs
    Then it reports unannotatedFactory at 4:10 covering "{ db }"
    And applying suggestion addSatisfies gives
      """ts
      type AppDeps = { db: Pool; repo: Repo }
      wire({
        db: () => makePool(),
        repo: ({ db }) => makeRepo(db),
      } satisfies Factories<AppDeps>)
      """

  @fix:suggest @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: an interface named AppDeps also enables the suggestion
    Given "Factories" is imported as a type from "@better-effect/wire"
    And the source
      """ts
      interface AppDeps {
        db: Pool
        cache: Cache
      }
      export const deps = wire({ db: () => makePool(), cache: (d) => makeCache(d.db) })
      """
    When the rule runs
    Then it reports unannotatedFactory at 5:58 covering "d"
    And applying suggestion addSatisfies gives
      """ts
      interface AppDeps {
        db: Pool
        cache: Cache
      }
      export const deps = wire({ db: () => makePool(), cache: (d) => makeCache(d.db) } satisfies Factories<AppDeps>)
      """

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: AppDeps exists but Factories is not imported, report only
    Given the source
      """ts
      type AppDeps = { db: Pool; repo: Repo }
      wire({
        db: () => makePool(),
        repo: ({ db }) => makeRepo(db),
      })
      """
    When the rule runs
    Then it reports unannotatedFactory at 4:10 covering "{ db }"
    And the report has no suggestions

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: Factories is imported but no AppDeps type exists, report only
    Given "Factories" is imported as a type from "@better-effect/wire"
    And the source
      """ts
      wire({
        db: () => makePool(),
        repo: ({ db }) => makeRepo(db),
      })
      """
    When the rule runs
    Then it reports unannotatedFactory at 3:10 covering "{ db }"
    And the report has no suggestions

  @fix:suggest @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: the depsTypeName option names another deps type
    Given the rule option { depsTypeName: 'Services' }
    And "Factories" is imported as a type from "@better-effect/wire"
    And the source
      """ts
      type Services = { db: Pool; repo: Repo }
      wire({
        db: () => makePool(),
        repo: ({ db }) => makeRepo(db),
      })
      """
    When the rule runs
    Then it reports unannotatedFactory at 4:10 covering "{ db }"
    And applying suggestion addSatisfies gives
      """ts
      type Services = { db: Pool; repo: Repo }
      wire({
        db: () => makePool(),
        repo: ({ db }) => makeRepo(db),
      } satisfies Factories<Services>)
      """

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: every unannotated factory of the map is reported
    Given the source
      """ts
      wire({
        db: () => makePool(),
        repo: ({ db }) => makeRepo(db),
        mailer: (deps) => makeMailer(deps.repo),
        queue: async function ({ db }) { return makeQueue(db) },
      })
      """
    When the rule runs
    Then it reports unannotatedFactory at 3:10 covering "{ db }"
    And it reports unannotatedFactory at 4:12 covering "deps"
    And it reports unannotatedFactory at 5:26 covering "{ db }"

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: a method shorthand factory is checked like an arrow factory
    Given the source
      """ts
      wire({
        db: () => makePool(),
        async repo({ db }) {
          return makeRepo(db)
        },
      })
      """
    When the rule runs
    Then it reports unannotatedFactory at 3:14 covering "{ db }"

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: a type argument, a satisfies clause or an as clause anchors the map
    Given the source
      """ts
      wire<AppDeps>({ db: () => makePool(), repo: ({ db }) => makeRepo(db) })
      wire({ db: () => makePool(), repo: ({ db }) => makeRepo(db) } satisfies Factories<AppDeps>)
      wire({ db: () => makePool(), repo: ({ db }) => makeRepo(db) } as Factories<AppDeps>)
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: an annotated, unused or missing first parameter is valid
    Given the source
      """ts
      wire({
        db: () => makePool(),
        repo: ({ db }: AppDeps) => makeRepo(db),
        mailer: (deps: AppDeps) => makeMailer(deps.repo),
        clock: (_deps) => makeClock(),
        meta: ({}) => makeMeta(),
        cfg: (_, { signal }) => makeConfig(signal),
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: a map that is not an object literal is not checked
    Given the source
      """ts
      const factories = { db: () => makePool(), repo: ({ db }) => makeRepo(db) }
      wire(factories)
      wire({ ...factories, extra: () => makeExtra() })
      """
    When the rule runs
    Then it reports nothing
    And the identifier "factories" is not an object literal at the call, and a spread element is skipped

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: wire reached through an alias is followed
    Given "wire" is imported as "build" from "@better-effect/wire"
    And the source
      """ts
      build({
        db: () => makePool(),
        repo: ({ db }) => makeRepo(db),
      })
      """
    When the rule runs
    Then it reports unannotatedFactory at 3:10 covering "{ db }"

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: a wire function of another library is valid
    Given "wire" is imported from "some-di-lib"
    And the source
      """ts
      wire({
        db: () => makePool(),
        repo: ({ db }) => makeRepo(db),
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: an invalid option value is rejected by the schema
    Given the rule option { depsTypeName: 7 }
    When the rule is configured
    Then the host reports a configuration error for the rule schema
    And the empty string and the unknown key { typeName: 'X' } are rejected the same way

  @fix:suggest @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: applying the suggestion makes a second pass clean
    Given "Factories" is imported as a type from "@better-effect/wire"
    And the source
      """ts
      type AppDeps = { db: Pool; users: Users }
      wire({
        db: () => makePool(),
        users: ({ db }) => makeUsers(db),
      })
      """
    When the rule runs and suggestion addSatisfies is applied
    And the rule runs again on the output
    Then the second run reports nothing

  @fix:suggest @rule:no-unannotated-factory @phase3 @catalogue:18 @DL-32
  Scenario: identical reports on all hosts, no type information
    Given "Factories" is imported as a type from "@better-effect/wire"
    And the source
      """ts
      type AppDeps = { db: Pool; orders: Orders }
      wire({
        db: () => makePool(),
        orders: ({ db }) => makeOrders(db),
      })
      """
    When the rule runs on ESLint 10 without a type-aware parser, on oxlint and on rslint
    Then every host reports unannotatedFactory at 4:12 covering "{ db }" with the same message text
    And hosts that apply suggestions offer addSatisfies with the same output
    And no host crashes or needs type information
```
