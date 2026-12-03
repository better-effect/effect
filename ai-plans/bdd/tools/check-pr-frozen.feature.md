@tools @ci
Feature: frozen-tests check on pull requests
  Every pull request to main gets a check run named "frozen-tests". It proves that no frozen path
  changed since the RED commit that RED review recorded as a "RED-SHA:" line in the pull request body
  (set-up item S-2, AGENTS.md section 3). The gate is "node tools/scripts/check-pr-frozen.ts". It reads
  PR_BODY, PR_DRAFT and BASE_SHA from the environment and runs inside a checkout of the pull request head.
  Trust boundary: the workflow runs the copies of the two gate scripts taken from the base commit,
  never the copies of the pull request under test.
  There is one exemption: a frozen path that RED never touched, that main changed after RED, and whose
  whole tree entry (mode, type and id, or its absence) at HEAD is the one inherited from main.
  The bootstrap step of the workflow has four outcomes: a notice while the gate is not on main yet
  [WF-04a], an error for an unavailable base [WF-04b], an error for a base that predates the gate [WF-04c],
  and otherwise the run of the base copy with its exit code [WF-04d].
  The gate step is the step with the id "frozen-gate" of the job "frozen-tests", the required check; a
  step of any other job does not count as the gate step.
  The gate cases run its command line in throwaway git repositories. The workflow cases read the file
  as text or run its gate step with bash. This is repository tooling with no upstream behaviour
  (ST-46), so no scenario has a @B- or @upstream tag.

  Background:
    Given a repository whose "main" holds the commit "base" with "src/a.ts" and "other/test/x.spec.ts"
    And a branch "issue-1" with a RED commit that adds "pkg/test/a.spec.ts" and "pkg/test/b.spec.ts"

  Scenario: [PF-00] the gate script exists (valid)
    Given the repository
    Then "tools/scripts/check-pr-frozen.ts" exists

  Scenario: [PF-01] a draft pull request without a baseline passes (valid)
    Given a draft pull request whose body has no "RED-SHA:" line
    When the gate runs
    Then it exits 0 and prints "draft pull request without RED-SHA: frozen paths are not locked yet"

  Scenario: [PF-02] a ready pull request that changes no frozen path needs no baseline (valid)
    Given a ready pull request without a "RED-SHA:" line whose branch changes only "src/a.ts" against its base
    When the gate runs
    Then it exits 0 and prints "no frozen path changed; no RED-SHA needed"

  Scenario: [PF-03] a ready pull request with frozen changes and no baseline line fails (invalid)
    Given a ready pull request without a "RED-SHA:" line that adds frozen paths against its base
    When the gate runs
    Then it exits 1, lists the paths and prints "a ready pull request that changes frozen paths needs a RED-SHA line from RED review"

  Scenario: [PF-04] a malformed baseline line counts as no baseline (invalid)
    Given a ready pull request whose body says "RED-SHA: tbd" and that adds frozen paths against its base
    When the gate runs
    Then it exits 1, lists the paths and prints "a ready pull request that changes frozen paths needs a RED-SHA line from RED review"

  Scenario: [PF-05] only other files changed after the RED commit (valid)
    Given a body with Windows line ends whose "RED-SHA:" line names the RED commit, and a later commit
    that changes only "src/a.ts"
    When the gate runs
    Then it exits 0 and prints "frozen paths unchanged since" with the short sha

  Scenario: [PF-06] a spec, a fixture or a feature file changed after the RED commit fails (invalid)
    Given a "RED-SHA:" line that names the RED commit
    And a later commit that changes "pkg/test/a.spec.ts" and adds "pkg/fixtures/f.json" and "ai-plans/bdd/x/a.feature.md"
    When the gate runs
    Then it exits 1, prints "frozen paths changed since" with the short sha and lists the three files

  Scenario: [PF-07] a frozen change inherited unchanged from main is exempt (valid)
    Given main changed "other/test/x.spec.ts" after the RED commit and the branch merged main
    When the gate runs with the new tip of main as the base
    Then it exits 0 and prints "frozen paths unchanged since" with the short sha

  Scenario: [PF-08] a baseline outside the history of the head fails (invalid)
    Given a "RED-SHA:" line, written in upper case, that names a commit of an unrelated branch
    When the gate runs
    Then it exits 1 and prints "RED-SHA <sha> is not in the history of the pull request head" with the sha in lower case

  Scenario: [PF-09] a baseline the repository does not know is an error (exceptional)
    Given a "RED-SHA:" line that names "ffffffffffffffffffffffffffffffffffffffff"
    When the gate runs
    Then it exits 2 and prints "unknown commit ffffffffffffffffffffffffffffffffffffffff"

  Scenario: [PF-10] two different baseline lines are an error (exceptional)
    Given a body with two "RED-SHA:" lines that name different commits
    When the gate runs
    Then it exits 2 and one line of the message names "RED-SHA" and says that the lines conflict
    ("two", "different", "conflicting", "multiple" or "more than one")

  Scenario: [PF-11] a missing base sha is an error (exceptional)
    Given no BASE_SHA in the environment
    When the gate runs
    Then it exits 2 and one line of the message names "BASE_SHA" and says that it is missing
    ("missing", "not set", "unset" or "required")

  Scenario: [PF-12] a RED test deleted after the RED commit fails (invalid)
    Given a "RED-SHA:" line that names the RED commit, and a later commit that deletes "pkg/test/b.spec.ts"
    When the gate runs
    Then it exits 1, prints "frozen paths changed since" with the short sha and lists "pkg/test/b.spec.ts"

  Scenario: [PF-13] a merge of main never hides a later change of a RED spec (invalid)
    Given the branch merged main as in PF-07 and a later commit changes "pkg/test/a.spec.ts"
    When the gate runs
    Then it exits 1, lists "pkg/test/a.spec.ts" and does not list "other/test/x.spec.ts"

  Scenario: [PF-14] a path that the RED commit touched is never exempt (invalid)
    Given the RED commit changed "other/test/x.spec.ts", main changed it differently and the merge kept the version of main
    When the gate runs
    Then it exits 1, prints "frozen paths changed since" with the short sha and lists "other/test/x.spec.ts"

  Scenario: [PF-15] a mode change of an inherited file fails (invalid)
    Given the branch merged main as in PF-07 and a later commit only makes "other/test/x.spec.ts" executable
    When the gate runs
    Then it exits 1, prints "frozen paths changed since" with the short sha and lists "other/test/x.spec.ts"

  Scenario: [PF-16] paths with non-ASCII names are read, matched and reported as stored (valid, invalid)
    Given a ready pull request without a baseline whose RED commit also adds "ai-plans/bdd/x/é.feature.md"
    When the gate runs
    Then it exits 1 and standard output has that path as a line of its own, with no quote and no octal escape
    Given a baseline on a RED commit that also adds "pkg/é.spec.ts", and a later commit that changes it
    When the gate runs
    Then it exits 1 and standard output has that path as a line of its own, with no quote and no octal escape
    Given "base" also holds "other/test/ü.spec.ts", main changed it after the RED commit and the branch merged main
    When the gate runs with the baseline
    Then it exits 0

  Scenario: [PF-17] a baseline from the history of the base branch fails (invalid)
    Given a "RED-SHA:" line that names the commit "base", which the head contains
    When the gate runs
    Then it exits 1 and prints "RED-SHA <sha> is in the history of the base branch; it must name the RED commit of this pull request"

  Scenario: [WF-01] the check runs on every event that can change its answer (valid)
    Given the workflow ".github/workflows/frozen-tests.yml"
    Then its "on.pull_request" block limits it to the branch "main"
    And the same block lists the types for opened, pushed, reopened, edited, marked ready and converted to draft

  Scenario: [WF-02] pull request data reaches the gate step only through its environment (valid)
    Given the workflow ".github/workflows/frozen-tests.yml"
    Then the "env" block of the gate step in the job "frozen-tests" sets PR_BODY, PR_DRAFT, BASE_SHA and BASE_REF
    from the body, draft flag, base sha and base ref
    And those four expressions appear on no other line of the workflow
    And the script of the gate step holds no workflow expression

  Scenario: [WF-03] the gate runs the copies from the base commit (valid)
    Given the script of the gate step in the job "frozen-tests"
    Then it writes "tools/scripts/check-pr-frozen.ts" and "tools/scripts/check-tests-frozen.ts" of "$BASE_SHA" into "$RUNNER_TEMP/gate" with "git show"
    And only then runs "node" on the copy of "check-pr-frozen.ts" in that folder

  Scenario: [WF-04a] bootstrap passes with a notice while the gate is not on main (valid)
    Given a verified base without the gate script, an "origin/main" without it, and a head that adds the script and the workflow
    When the script of the gate step runs with bash
    Then it exits 0 and prints "::notice::frozen-tests gate is not on the base branch yet (bootstrap)"

  Scenario: [WF-04b] an unavailable base is an error, never a bootstrap (exceptional)
    Given BASE_SHA "ffffffffffffffffffffffffffffffffffffffff", which neither the clone nor origin has
    When the script of the gate step runs with bash
    Then it exits 1 and prints "::error::base commit <sha> is not available after fetch"

  Scenario: [WF-04c] a base that predates the gate is an error on any other pull request (invalid)
    Given a verified base without the gate script
    And a head that adds neither file, a head that adds only the script, or an "origin/main" that already has the gate
    When the script of the gate step runs with bash
    Then it exits 1 and prints "::error::base commit <sha> predates the frozen-tests gate and this pull request does not add it"
    And it says "push a commit, or edit or reopen the pull request, so the check gets the current base"

  Scenario: [WF-04d] the copy from the base commit runs and its exit code is passed on (valid)
    Given a base whose gate script prints "base gate" and sets exit code 3, and a head whose script prints "head gate"
    When the script of the gate step runs with bash
    Then the output holds "base gate" and not "head gate", and the step exits 3

  Scenario: [WF-05] the workflow is locked down and has the required check name (valid)
    Given the workflow ".github/workflows/frozen-tests.yml"
    Then its permissions are "contents: read" only
    And every action is pinned to a 40 character commit sha with a version comment
    And the checkout step of the job "frozen-tests" takes, under "with", the head sha of the pull request
    and "fetch-depth: 0"
    And that job is named "frozen-tests" and holds the gate step
