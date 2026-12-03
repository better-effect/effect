# Feature: the upgrade report agrees with the files it generated, and says why repair did nothing (T-1599; feedback-worker run 3, gaps R8 and R9)

  As a developer who reads be-migration/report.md after `better-effect upgrade`
  I want "generated N" in the summary, the Generated section and the files on disk to say the same thing
  And I want a plain reason when the repair stage ran no round while the check still has findings
  So that I never hunt for a file the report promised, and never wonder whether repair was skipped by a bug

  Background
    Given a project whose codemod rewrote `Effect.tryPromise` sites (row `Effect.tryPromise`, which may introduce `airlock` and `UnknownFailure`)
    And the real generate stage, which writes `airlocks/unknown.ts` only when a migrated file imports it
    And the check, repair and dependency stages are stubs

  Rule 1: a site is reported as generated only when its module was generated (or was already present) in this run

  Scenario: tryPromise sites rewritten with an inline classifier are not reported as generated
    Given the rewritten source writes `airlock({ classify, retryOnError: false })(…)` inline and imports nothing from `airlocks/`
    When upgrade runs
    Then report.json summary.byTarget.generated is 0 and the two tryPromise sites have target kind `better-effect`
    And report.json generated.airlocks is empty and no file `airlocks/unknown.ts` exists
    And report.md summary says `generated 0` and its Generated section says `Airlocks: -`

  Scenario: a module a migrated file imports is generated, listed and counted
    Given the rewritten source imports `UnknownFailure` from `../airlocks/unknown.ts`
    When upgrade runs
    Then `airlocks/unknown.ts` exists on disk
    And report.json generated.airlocks is `["airlocks/unknown.ts"]`
    And the tryPromise sites have target kind `generated` and module `airlocks/unknown.ts`
    And report.md summary says `generated 2` for the two sites and its Generated section lists `airlocks/unknown.ts`

  Scenario: counts, section and disk agree for every generated module (invariant)
    Given any run of the two scenarios above
    Then the module of every site with target kind `generated` is listed in generated.airlocks or generated.helpers
    And every listed path exists on disk
    And summary.byTarget.generated equals the number of sites with target kind `generated`

  Scenario: a module that was already in the project and is imported counts as generated (exceptional)
    Given `airlocks/unknown.ts` already exists and the rewritten source imports it
    When upgrade runs
    Then the file is not overwritten, it is listed under Generated and the sites have target kind `generated`

  Scenario: a row that introduces no generated name keeps its own target (unchanged)
    Given a rewritten `Effect.runPromise` site
    When upgrade runs
    Then its target is `better-effect` with module `@better-effect/core`, as before

  Rule 2: when repair runs no round, the run says why (upgrade.json notes)

  Scenario: type-check clean, check findings left (feedback-worker run 3)
    Given the repair stage found the project type-checking and ran 0 rounds
    And the check reports 3 findings
    When upgrade runs
    Then upgrade.json notes hold one line starting `repair:` that says 0 rounds, that the type-check was clean, that repair widens failures from compiler diagnostics only, and that 3 check findings are left for the polish loop or by hand
    And the exit code is still 1

  Scenario: type errors left and no fix applied
    Given the repair stage ran 0 rounds and 2 type errors remain
    When upgrade runs
    Then upgrade.json notes hold a `repair:` line that says 0 rounds and 2 type errors remain with no repair applicable
    And the exit code is still 3

  Scenario: repair did its work (no note)
    Given the repair stage ran 2 rounds and the project type-checks and the check is clean
    When upgrade runs
    Then upgrade.json notes hold no `repair:` line

  Scenario: nothing to repair and nothing to check (no note)
    Given the repair stage ran 0 rounds, the project type-checks and the check is clean
    When upgrade runs
    Then upgrade.json notes hold no `repair:` line and the exit code is 0

Unit tests are generated from this BDD description.
