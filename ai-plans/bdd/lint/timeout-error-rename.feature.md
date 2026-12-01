Feature: lint/timeout-error-rename
  As a team that migrated code to better-effect before the rename
  I want every lint rule and table that names core's deadline failure to say `TimeoutError`
  So that no rule goes blind, no import is added under a name core no longer exports, and the new name is protected

  Governing rules: DL-114 (`Timeout` becomes `TimeoutError { ms }`), S-lint-04 (no false positive without types).
  Depends on T-1503 (PR #220, `no-renamed-api` and its table `kit/renamed-api.ts`): the rewrite of an already
  migrated `Timeout` import is one more row there and is specified by T-1522 once that PR is merged; it is not
  specified here.

  Scenario: no-instanceof-failure judges the core TimeoutError class
    Given `import { TimeoutError } from '@better-effect/core'` and `e instanceof TimeoutError`
    When no-instanceof-failure runs
    Then it reports instanceofFailure with data { name: "TimeoutError" }
    And the fix is `e.name === 'TimeoutError'`

  Scenario: no-instanceof-failure no longer judges a core import named Timeout
    Given `import { Timeout } from '@better-effect/core'` and `e instanceof Timeout`
    When no-instanceof-failure runs
    Then it reports nothing

  Scenario: an aliased TimeoutError is still judged
    Given `import { TimeoutError as Late } from '@better-effect/core'` and `e instanceof Late`
    When no-instanceof-failure runs
    Then it reports instanceofFailure with data { name: "TimeoutError" }

  Scenario: no-tag-class-mismatch exempts TimeoutError as a base by default
    Given the default allowedBases
    Then the list holds "TimeoutError" and "OpFailure" and holds no "Timeout"
    And `class Slow extends TimeoutError {}` is not reported

  Scenario: unique-tag reserves TimeoutError and frees Timeout
    Given two classes `extends Tagged('TimeoutError')` and one `extends Tagged('Timeout')`
    When unique-tag runs
    Then the TimeoutError classes are reported with other "@better-effect/core"
    And the class tagged "Timeout" is not reported

  Scenario: the known-name table lists TimeoutError and not Timeout
    When I read KNOWN_NAMES
    Then one entry is { name: "TimeoutError", from: "@better-effect/core", typeOnly: false }
    And no entry is named "Timeout" from "@better-effect/core"
