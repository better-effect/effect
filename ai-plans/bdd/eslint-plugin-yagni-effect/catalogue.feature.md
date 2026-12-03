# Feature: Rule catalogue (BDD source of packages/lint/test/catalogue.spec.ts)

```gherkin
Feature: Rule catalogue
  As a rule author, a CLI user and an agent reading findings
  I want one data table that holds every rule's metadata, message text and preset membership
  So that lint messages, presets and the guide never drift apart

  Scenario: every registered rule has a built catalogue row
    Given the rules exported by the plugin
    Then each one has a row with status built, found by its id or by the name it was renamed from
    And a rule id without a row is unknown to rowOf and messagesOf fails for it

  Scenario: every built row has a registered rule whose messages equal the row text
    Given the built rows that are not borrowed
    Then each one belongs to a registered rule, by id or by the old name
    And the meta messages of a rule registered under the row id equal messagesOf for that id

  Scenario: messages say what is wrong and how to fix it
    Given every message of every row
    Then what is non-empty and has no trailing full stop
    And fix starts with an imperative verb
    And messagesOf joins them as what, a full stop, Fix, a colon and the fix text
    And no sentence of 40 characters or more is shared with the upstream test tree

  Scenario: preset membership
    Given the generated presets
    Then every member exists as a built row
    And migrate-from-effect contains every built migrate row, no-effect-import and the CK-05 rules
    And recommended contains no migrate row

  Scenario: renames are recorded
    Given the rename table
    Then no-tag-class-mismatch (the earlier error-extends-tagged was never published), no-throw-in-op (DL-122, from no-throw-failure), migrate-resources-logging, the four voice renames and the five DL-95 renames (T-1523) appear as renamedFrom

  Scenario: the plan ids all have a row
    Given the 54 plan ids, the router rules and the proposed or D1 rules (race-semantics, unwrap-at-edges, no-underscore-tag, no-conflicting-dep-names)
    Then each has a row

  Scenario: formatting a finding
    Given an error with an autofix, a warning without one, and a package check in package.json at line 0
    Then each is one line in the documented field order
    And a severity outside error and warn is a type error

  @DL-49 @PC-115 @D-H7-07
  Scenario: an autofixable finding names the full command
    Given an error with an autofix
    Then its line ends with " | autofix: better-effect check --fix"
    And AUTOFIX_SUFFIX is exactly that text

  @PC-115 @D-H7-07
  Scenario: no catalogue text names the old short command
    Given every what and fix text of every row
    Then none of them says to run `be` followed by a command

  Scenario: backlog rows stay out of presets
    Given the rows with status backlog
    Then they are in no generated preset

  Scenario: message contracts of the backlog rules
    Given a literal table from rule id to message ids and texts, copied from the BDD feature contracts and the committed rule stubs
    Then every listed row has exactly those message ids, each with the listed what and fix
    And no row of kind enforce keeps the placeholder message id found
    And a data placeholder is written {{name}}, as the rule reports it

  Scenario: row attributes follow the plan
    Given a literal table of the rows the re-plan changes or adds
    Then no-instant-network-retry needs syntax-subset, name-your-ops is an error, no-catch-all-in-op offers no fix
    And core-mcwa-only, no-top-level-await, no-runtime-sniffing, airlock-at-edges, race-semantics, unwrap-at-edges, no-underscore-tag and no-conflicting-dep-names have their listed severity, needs, fix and engine; the first seven are status built and registered (no-runtime-sniffing since #601, airlock-at-edges since #874, the others since T-990), no-conflicting-dep-names stays backlog

  Scenario: repo-only rows
    Given core-mcwa-only, no-top-level-await, no-runtime-sniffing and airlock-at-edges
    Then they are in the internal preset only, never in recommended, strict or migrate-from-effect

  Scenario: promoted rows (T-1139)
    Given race-semantics, unwrap-at-edges, no-underscore-tag, no-unused-deps and no-conflicting-dep-names
    Then race-semantics is in migrate-from-effect only (letter M, warn)
    And unwrap-at-edges, no-underscore-tag and no-unused-deps are in recommended, strict and migrate-from-effect (letter R); unwrap-at-edges and no-underscore-tag are errors, no-unused-deps is a warning
    And no-conflicting-dep-names is letter R at error with engine L1+L3 and needs types, so it lists recommended, strict, migrate-from-effect and typed, and it stays backlog

  Scenario: borrowed rows
    Given the borrowed rows consistent-type-imports, no-floating-promises, no-misused-promises and no-namespace, and the core borrowed rows no-empty, no-eval and no-new-func
    Then they have the status built (config only) and their kind stays borrowed
    And every built borrowed row has its third-party id in borrowed.recommended or borrowed.typed: a core row under its own id, the others under @typescript-eslint/<id>

  @DL-58 @DL-49
  Scenario: failure rows tell errors apart by name
    Given the rows no-nonexhaustive-switch, no-duplicate-error-name, no-instanceof-failure, no-name-class-mismatch, no-tag-on-data, no-unfiltered-retry, no-empty and no-catch-all-in-op
    Then their message texts say `name` and kind, where they used to say tag
    And the fix of no-instanceof-failure tells the user to compare `e.name === 'Name'`
    And none of these messages contains `_tag`, except those of no-tag-on-data

  @DL-58
  Scenario: the rows that flag the old field still name it, next to the new one
    Given no-tag-on-data and no-underscore-tag
    Then each message that mentions `_tag` also says that errors are told apart by `name`
    And no-tag-on-data tells the user to use a `kind` field for data unions

  @DL-58 @T-1287
  Scenario: the migrate-tagged-error data-class fix does not suggest the flagged field
    Given the row migrate-tagged-error and its autoTaggedClass message
    Then the fix tells the user to write `readonly kind = 'T'` on the plain class
    And the fix does not mention `_tag`, which no-tag-on-data and no-underscore-tag flag

  @DL-58 @T-1172
  Scenario: the migrate-tagged-error row has a message for a rewritten tag read and a note for a serialised failure
    Given the row migrate-tagged-error
    Then it holds autoErrorTagRead, which says errors are told apart by `name` and shows `e.name === 'Name'` and `switch (e.name)`
    And it holds noteErrorWire, which says the new failure has `name` where the old one had `_tag` and tells the user to check the wire format
    And its other message ids stay as they were

  @T-1317
  Scenario: the migrate-cache row has a message for a memo moved out of an op body
    Given the row migrate-cache
    Then it holds autoMemoHoist, which says a cache made inside an op is built again on every run and tells the user to create it once at module level
    And its other message ids stay as they were
    And its fix is still `fix` and its needs stay as they were

  @SP-17 @DL-48 @T-1177
  Scenario: the migrate-schedule row has a message for a retry that got the idempotent mark
    Given the row migrate-schedule
    Then it holds autoRetryIdempotent, which says a retry around a deadline needs the idempotent mark and tells the user to check that the call is safe to repeat or remove the retry
    And its other message ids stay as they were
    And its fix is still `fix` and its needs stay as they were

  @DL-50 @DL-49
  Scenario: name-your-ops shows the named form
    Given the row name-your-ops
    Then the unnamed-op fix shows `op<Spec>('chargeCard')(async ({ use, fail, deps, signal }) => ...)`
    And it mentions `traced('name', x)` only for an extra span
    And the what part says the span, the stack frame and `liveOps` cannot tell which op it is

  @DL-54
  Scenario: no-unsafe-transient names the flag and the statement-level deadlock
    Given the row no-unsafe-transient
    Then the what part says the list names a class without the `transient` flag, or a deadlock or serialization error on an airlock that wraps one SQL statement
    And the fix says to list only classes declared with the `transient` flag, or to list a deadlock on the airlock that wraps the whole transaction, or to remove the entry
    And the message ids stay as they are

  @T-1179 @DL-54 @D-H7-01
  Scenario: migrate-promise-interop writes retry false
    Given the row migrate-promise-interop
    Then the autoAirlock fix says to wrap the call once in an inline `airlock({ classify, retry: false })` that names the failure
    And the message ids stay as they are

  @DL-62 @DL-49
  Scenario: unwrap-at-edges says what to type
    Given the row unwrap-at-edges
    Then the what part says `unwrap` throws inside an op body, so the typed failure is lost
    And the fix shows `await use(sub)` for inside an op and `unwrap(await run(op, deps, { signal }))` for edges

  @T-1167 @SP-13
  Scenario: the run and settle fallbacks name the four kinds and never an Outcome type
    Given the migrate-run row autoRunExit and the migrate-error-handling rows fallbackExitUsage and fallbackCause
    Then autoRunExit says the exit value is a cause tree while `run` returns a flat result read by `kind`, and the fix says to switch on `kind` (`ok`, `failure`, `defect`, `aborted`)
    And fallbackExitUsage tells to switch on the four kinds
    And fallbackCause tells to switch on `kind` of the result and read `error`, `defect`, `reason` or `errors`
    And no what or fix text of any row contains the word Outcome (a text that does is the exceptional case the check must catch)

  @T-1311
  Scenario: migrate-services autoLayerReturnType says why the annotation goes
    Given the migrate-services row autoLayerReturnType
    Then the what part says a `Layer.Layer<X, E>` return type has no factory map counterpart because the error comes from the factory
    And the fix says to drop the annotation and let the type be inferred

  @T-1312
  Scenario: migrate-services autoLayerParamType says why the parameter type changes
    Given the migrate-services row autoLayerParamType
    Then the what part says a `Layer.Layer<...>` parameter type holds a factory map now, which has no error or requirement arguments
    And the fix says to write `Record<string, (deps: never) => unknown>` as the parameter type

  @T-1316
  Scenario: the migrate-run fallbacks name the exact edit
    Given the migrate-run rows fallbackFlipTag and fallbackRunSync
    Then fallbackFlipTag says the flipped failure is not awaited where it is run, and the fix says to write `await run(op, {})` and read `error` when `kind` is `'failure'`
    And fallbackRunSync keeps its what part and the fix names both edits: `unwrap(await run(op, {}))` for an async caller, or a direct call when the operand is a plain function
    And neither fix asks for a hand-written failure tag (a text that does is the exceptional case the check must catch)

  @DL-58 @DL-49
  Scenario: no-underscore-tag says what to type
    Given the row no-underscore-tag
    Then the fix shows `class NotFound extends NamedError('NotFound')<{ id: string }> {}`, `e.name === 'NotFound'` and keying `recover` by `name`

  @G8-EA-07
  Scenario: no-unused-deps is a built row in recommended, strict and migrate-from-effect (T-1139)
    Given the row no-unused-deps
    Then it is a warning of kind enforce that needs syntax-subset, offers a suggestion, runs in L1 and has status built
    And it is in recommended, strict and migrate-from-effect, is registered, and has no placeholder message id found
    And its message says an op spec declares a dep that the body never reads, and the fix says to remove it from the spec or read it from `deps`

  @DL-123
  Scenario: no-renamed-api is a built row in recommended, strict and migrate-from-effect (T-1503)
    Given the row no-renamed-api
    Then it is an error of kind enforce that needs syntax, offers a fix, runs in L1 and has status built
    And it is in recommended, strict and migrate-from-effect and is registered
    And its message id is renamedApi, and the fix says to write the new name

  @Q17 @Q87
  Scenario: no-retry-if is a built type-aware row with a fix (#326)
    Given the row no-retry-if
    Then it is an error of kind enforce that needs types, offers a fix, runs in L2 and has status built
    And it is in recommended, strict, migrate-from-effect and typed and is registered
    And its goal says failures are retried through retryOnError and values through retryIf, and it cites lint-and-tooling-plan §3.1 #21
    And its message ids are retryIfTakesError, retryIfDoesNotFitRetryOnError and retryOnErrorAlreadySet

  @DL-58 @G8-EA-07
  Scenario: the plan ids are counted again
    Given the 54 plan ids and the flagged rows race-semantics, unwrap-at-edges, no-underscore-tag, no-conflicting-dep-names and no-unused-deps
    Then there are 59 plan ids with a row
    And explicit-concurrency has no row (dropped by DL-59)

  @Q22
  Scenario: the dropped no-effect-construct is unknown to the catalogue (owner decision Q22)
    Given the id no-effect-construct
    Then rowOf finds no row and messagesOf fails with a message naming the id

  Scenario: rows cite the plan section and row number
    Given the touched rows
    Then each docRow names the plan section and the row number, for example "lint-and-tooling-plan §3.2c #59"
    And no preset membership changes with the citation

  Scenario: texts only (exceptional)
    Given the touched rows
    Then severity, needs, fix kind and engine of every row other than the promoted rows are as before this change

  Scenario: onExit appears only next to scope (T-1289, DL-55)
    Given the what and fix text of every row
    Then every mention of onExit sits inside a code span that also contains scope(
    And the explicit-scope-exit fixes show the whole call, scope(fn, { onExit: 'abort' }) and scope(fn, { onExit: 'join' })
    And a text with no onExit at all is valid
    And a text with onExit in a span without scope( is the exceptional case the check must catch
```
