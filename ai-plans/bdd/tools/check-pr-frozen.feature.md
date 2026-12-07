@tools @ci
Feature: frozen-tests check on pull requests
  Every pull request to main gets a check run named "frozen-tests". It proves that no frozen path
  changed since the RED commit that RED review recorded as a "RED-SHA:" line in the pull request body
  (set-up item S-2, AGENTS.md section 3). The gate is "node tools/scripts/check-pr-frozen.ts". It reads
  PR_BODY, PR_DRAFT and BASE_SHA from the environment and runs inside a checkout of the pull request head.
  Trust boundary: the workflow runs the copies of the two gate scripts taken from the tip of the base
  branch in its checkout, never the copies of the pull request under test, and gives the gate that tip
  as BASE_SHA. It does not use the base commit of the event, which can be older than the gate, than a
  later fix of it, or than base commits the head already holds.
  Below, "the tip" is the commit of "refs/remotes/origin/<base branch>" in the checkout, and "the event
  commit" is an older commit of that branch, from which the head forked.
  There is one exemption: a frozen path that RED never touched, that main changed after RED, and whose
  whole tree entry (mode, type and id, or its absence) at HEAD is the one inherited from main.
  The gate step of the workflow has these outcomes: the run of the copy from the base branch tip with
  its exit code and that tip as BASE_SHA [WF-04a] [WF-04b] [WF-04d] [WF-04f], an error for a base branch
  without the gate [WF-04c], and an error for a base branch that cannot be resolved [WF-04e]. With the
  real gate scripts it refuses a RED-SHA from the base branch [WF-06a] and judges only what the pull
  request changed itself [WF-06b] [WF-06c].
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
    Then the "env" block of the gate step in the job "frozen-tests" sets PR_BODY, PR_DRAFT and BASE_REF
    from the body, draft flag and base ref
    And those three expressions appear on no other line of the workflow
    And no line of the workflow holds "github.event.pull_request.base.sha"
    And the script of the gate step holds no workflow expression

  Scenario: [WF-03] the gate and its base come from the tip of the base branch (valid)
    Given the script of the gate step in the job "frozen-tests"
    Then it sets "base_tip" from "refs/remotes/origin/$BASE_REF^{commit}" with "git rev-parse --verify"
    And it then writes "tools/scripts/check-pr-frozen.ts" and "tools/scripts/check-tests-frozen.ts" of "$base_tip"
    into "$RUNNER_TEMP/gate" with "git show"
    And only then runs "node" on the copy of "check-pr-frozen.ts" in that folder with BASE_SHA set to "$base_tip"

  Scenario: [WF-04a] an event base that predates the gate runs the gate of the base branch tip (valid)
    Given an event commit without the gate script and a tip that holds a gate which prints "tip gate" and sets exit code 3
    When the script of the gate step runs with bash
    Then the output holds "tip gate" and the step exits 3

  Scenario: [WF-04b] the gate receives the tip of the base branch as BASE_SHA (valid)
    Given a base branch whose gate prints its BASE_SHA, one commit on that branch after the event commit,
    and an environment whose BASE_SHA names the event commit
    When the script of the gate step runs with bash
    Then the output holds the tip and not the event commit

  Scenario: [WF-04c] a base branch without the gate fails, also for a pull request that adds it (invalid)
    Given a base branch without the gate script
    And a head that adds neither file, or a head that adds the script and the workflow
    When the script of the gate step runs with bash
    Then it exits 1 and prints "::error::base branch main does not hold the frozen-tests gate; restore tools/scripts/check-pr-frozen.ts on that branch"
    And the copy of the head does not run
    And no line advises a push, an edit or a reopen

  Scenario: [WF-04d] neither the head copy nor the copy at the event base replaces the tip copy (valid)
    Given a gate at the event commit that prints "base gate" and sets exit code 3, a gate on the tip that
    prints "tip gate" and sets exit code 4, and a head whose gate prints "head gate"
    When the script of the gate step runs with bash
    Then the step exits 4 and the output holds "tip gate", not "base gate" and not "head gate"

  Scenario: [WF-04e] a base branch that cannot be resolved fails (exceptional)
    Given BASE_REF "gone", which origin does not have
    When the script of the gate step runs with bash
    Then it exits 1 and prints "::error::base branch gone is not available in the checkout; the checkout step needs the full history (fetch-depth: 0)"
    And no copy of the gate runs

  Scenario: [WF-04f] a tag named like the remote branch does not replace the base branch tip (exceptional)
    Given a gate at the event commit that sets exit code 2, a gate on the tip that prints "tip gate" and
    sets exit code 3, a head whose gate prints "head gate", and a tag "origin/main" on the head commit
    When the script of the gate step runs with bash
    Then the step exits 3 and the output holds "tip gate", not "base gate" and not "head gate"

  Scenario: [WF-05] the workflow is locked down and has the required check name (valid)
    Given the workflow ".github/workflows/frozen-tests.yml"
    Then its permissions are "contents: read" only
    And every action is pinned to a 40 character commit sha with a version comment
    And the checkout step of the job "frozen-tests" takes, under "with", the head sha of the pull request
    and "fetch-depth: 0"
    And that job is named "frozen-tests" and holds the gate step

  Scenario: [WF-07] [regression] the gate cannot be skipped and its failure fails the required check (valid, invalid)
    Given the workflow ".github/workflows/frozen-tests.yml"
    Then the job "frozen-tests" has no "if", "needs" or "continue-on-error" key
    And its gate step has no "if", "shell" or "continue-on-error" key
    And the script of the gate step does not switch "errexit" off, sets no "trap" and ends with the line
    that runs the gate copy, with nothing behind the command
    But a copy of the workflow with one of those keys on the job or the step, with "|| true" behind the
    run, with a command after the run, with "set +e" or with a "trap" is reported

  Scenario: [WF-06a] a RED-SHA that reached the base branch after the fork is refused (invalid)
    Given the two gate scripts of this repository on the base branch
    And a commit "R" that reaches that branch after the head forked, a head that merged it,
    and a ready body with "RED-SHA:" naming "R"
    When the script of the gate step runs with bash
    Then it exits 1 and prints "RED-SHA <R> is in the history of the base branch; it must name the RED commit of this pull request"

  Scenario: [WF-06b] frozen files that a merge of the base branch brought need no RED-SHA (valid)
    Given the two gate scripts of this repository on the base branch
    And a spec that reaches that branch after the head forked, and a head that merged it and changes
    no frozen path of its own, ready without a "RED-SHA:" line
    When the script of the gate step runs with bash
    Then it exits 0 and prints "no frozen path changed; no RED-SHA needed"

  Scenario: [WF-06c] after a merge of the base branch only the own frozen change is reported (exceptional)
    Given the two gate scripts of this repository on the base branch
    And a RED commit of the head that adds a spec, another spec that then reaches the base branch,
    a head that merged it and afterwards edited its own spec, and a body with "RED-SHA:" naming the RED commit
    When the script of the gate step runs with bash
    Then it exits 1, prints "frozen paths changed since" with the short sha and lists the own spec
    And it does not list the spec of the base branch
