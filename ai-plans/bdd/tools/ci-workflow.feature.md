@tools @ci
Feature: CI workflow runs the pnpm check gates
  Every pull request to main gets one GitHub Actions job named CI that runs the gates of pnpm check.
  The per-project targets run on the projects affected against origin/main. The repository-wide
  targets of the tools project run on every pull request, because affected alone would skip them.
  The gate list has one home, scripts.check in package.json, and the workflow may not drift from it.
  The cases read .github/workflows/ci.yml, package.json and docs/process.md as text. This is
  repository tooling with no upstream behaviour (ST-46), so no scenario has a @B- or @upstream tag.

  Scenario: [CI-01] the workflow token can only read (valid)
    Given the workflow .github/workflows/ci.yml
    When its token permissions are read
    Then "permissions:" grants "contents: read"
    And no line grants a "write" scope

  Scenario: [CI-02] the workflow runs the same gate targets as pnpm check (valid)
    Given the workflow .github/workflows/ci.yml and scripts.check in package.json
    When the "-t" lists of its "pnpm nx affected" and "pnpm nx run-many ... -p tools" commands are joined
    Then they hold exactly the targets of the "-t" list of scripts.check
    And each of these commands runs in a separate named step:
      "pnpm nx sync:check"
      "pnpm nx run-many -t build -p lint"
      "pnpm nx affected -t lint,typecheck,test,build,size --base=origin/main"
      "pnpm nx run-many -t format-check,test,boundaries,clean-room,jscpd,behaviour-coverage,banned-words -p tools"

  Scenario: [CI-03] a gate dropped from the workflow is reported (invalid)
    Given a copy of .github/workflows/ci.yml without the "banned-words" target
    When the copy is compared with the targets of scripts.check
    Then exactly "banned-words" is reported missing

  Scenario: [CI-04] pnpm check runs banned-words and leaves frozen-tests out (valid)
    Given scripts.check in package.json
    When its targets are read
    Then they include "banned-words"
    And the script does not name "frozen-tests", which cannot run without a RED sha

  Scenario: [CI-05] the clean-room reference is fetched at the pinned commit before the gate (valid and invalid)
    Given the workflow .github/workflows/ci.yml and docs/process.md
    When the commit after "git -C ai-plans/upstream/effect-src checkout" is read from each
    Then both name the same commit of 40 hex characters
    And the reference is cloned into ai-plans/upstream/effect-src and checked out before the step that runs the clean-room target
    But a copy of the workflow that checks out another commit does not match the pin of docs/process.md
    And a command text without that checkout has no pin

  Scenario: [CI-06] every action is pinned to a commit and names its version (valid and invalid)
    Given the workflow .github/workflows/ci.yml
    When its "uses:" lines are checked
    Then each names a commit of 40 hex characters followed by "# v<version>"
    But "uses: actions/checkout@v7" is reported unpinned
    And a commit without the version comment is reported unpinned

  Scenario: [CI-07] every pull request to main is checked with the full history (valid)
    Given the workflow .github/workflows/ci.yml
    When its triggers and its checkout step are read
    Then "on:" has only "pull_request:", and that has only "branches: [main]"
    And so there is no "types:", "paths:" or "paths-ignore:" filter
    And the actions/checkout step sets "fetch-depth: 0"

  Scenario: [CI-08] the one job has the name of the required check (valid)
    Given the workflow .github/workflows/ci.yml
    When its jobs are read
    Then there is exactly one job
    And its name is exactly "CI"

  Scenario: [CI-09] the name of a failing step says how to reproduce it (valid)
    Given the workflow .github/workflows/ci.yml
    When the steps that have "run:" are read
    Then each of them has a "name:" that contains "pnpm", "git" or "npm"
