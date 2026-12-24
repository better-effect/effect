# The test-scope check

- The runner runs this check at each RED push and sends its result back as a follow-up. A worker model does not run it: the director does. A person or a measurement of the director runs it by hand.
- <action>build:red-scope-check</action>. Give it the newest RED commit.
- It runs from a worktree on the newest main, or on a branch that holds the newest main. The rules of the check are in its script, and a script from an old commit checks with old rules. A branch holds the newest main only when <action>vcs:holds-newest-main</action> exits 0. A merge of main from earlier the same day is not enough.
- It checks the files that changed from the fork point with main up to that commit. The word "since" in its output names that commit, as you gave it: `HEAD` gives `since HEAD`, and that is a full check.
- The newest RED commit can be a merge of main into the branch, with GREEN commits of an earlier round below it, for example the `sha=` of a RED READY marker after a repair. Give that merge commit as it is. The check reads every commit from the fork point up to it and skips the merge commits. Do not run it again on the parents of the merge: one run on the marker sha is the check.
- The check reads the commit from your clone. In a worker run the runner fetched the issue branch before your order: the worktree holds its head, and `inputs/branch.md` names that head. Run no fetch there. When the check refuses with `unknown commit <sha>`, the branch no longer holds that sha, for example a RED READY sha after a rewrite of the branch. The marker is stale: say so in your verdict. In a single-job session, fetch the head of the PR with <action>vcs:fetch-pr-head</action>, then run the check again on the same sha. Do not give `HEAD` in its place: your `HEAD` can hold other commits.
- Never give the merge base or a commit of main. The fork point is then that commit, no file changed, and the check passes with nothing checked.
- The pass: the line `RED scope: all files changed since <sha> are in scope`, and exit code 0.
- It lists each file that is out of scope. It must list none.
- When the branch holds GREEN commits, it prints `RED scope: GREEN commits on the branch: <n>`. A file that only GREEN commits changed is in scope. It does not check the shape of the stubs then, and says so in a line that starts with `red-scope: the stub shape is not checked`. Source: `tools/scripts/check-red-scope.ts` and `tools/scripts/red-scope-history.ts`. It runs on the newest RED commit of the head only, never on a stub tree that holds no commit. Copy the `stub shape is not checked` line into the hand-off, so red review knows that it reads the stubs itself.
- It reads the red-files block of the approved plan only when these variables are set: `GITHUB_TOKEN`, `GITHUB_REPOSITORY` (`owner/repo`) and `PR_BODY` (the PR body, with its `Closes #<n>` line). Without them it prints `the approved red-files list was not read` and checks with the default rules only. A person sets all four with <action>build:red-scope-check-with-plan</action>. The block comes from the issue, not from the PR body: the check takes the newest `PLAN READY` comment of the issue that is older than the approving plan verdict, and reads the `red-files` block in it. `PR_BODY` gives only the issue number of its `Closes #<n>` line.
- It uses the newest verdict of the issue that starts with `VERDICT:` and has a line that starts with `stage=plan-review` (`ai-sdlc/common-knowledge/review/reviews-and-verdicts.md`). A verdict without that line does not count, also when it approves: the check falls back to an older verdict. Source: `tools/scripts/red-scope-plan.ts`. When the approving verdict has no such line, ask a person to add it to that verdict, below `ROUND:`, with the round, reviewer, models and sha that the verdict names. Nothing else in the verdict changes.
- When `GITHUB_HEAD_REF` is set to a branch `issue-<n>`, `<n>` must be the issue of the `Closes #<n>` line. Locally you can leave it unset.
- It reads only the comments of accounts with the association `MEMBER` or `OWNER`. A plan ready marker or a verdict from a `COLLABORATOR` account has no effect: the check uses the default rules. In a single-job session, read the association with <action>tracker:list-comment-authors</action>. A worker run has no input that holds the association. When the gate reports that it read no approved red-files list, ask a person with a <fact>tracker.markers:question</fact> marker and the label <fact>tracker.labels:waiting-on-a-person</fact>. The outcome is `blocked`. When the plan ready marker that holds the red-files block is from such an account, ask a person.

<setup>

- `ai-sdlc/repository/setup/build.md`
- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
