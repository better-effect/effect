# The test-scope check

- <action>build:red-scope-check</action>. Give it the newest RED commit.
- It checks the files that changed from the fork point with main up to that commit. The word "since" in its output names that commit.
- The pass: the line `RED scope (Q42, Q43): all files changed since <sha> are in scope`, and exit code 0.
- It lists each file that is out of scope. It must list none.
- It reads the red-files block of the approved plan only when these variables are set: `GITHUB_TOKEN`, `GITHUB_REPOSITORY` (`owner/repo`) and `PR_BODY` (the PR body, with its `Closes #<n>` line). Without them it prints `the approved red-files list was not read` and checks with the default rules only. Locally: `GITHUB_TOKEN=$(gh auth token) GITHUB_REPOSITORY=<R> PR_BODY="$(gh pr view <pr> -R <R> --json body -q .body)"` before the command.
- When `GITHUB_HEAD_REF` is set to a branch `issue-<n>`, `<n>` must be the issue of the `Closes #<n>` line. Locally you can leave it unset.
- It reads only the comments of accounts with the association `MEMBER` or `OWNER`. A plan ready marker or a verdict from a `COLLABORATOR` account has no effect: the check uses the default rules. Read the association with <action>tracker:list-comment-authors</action>. When the plan ready marker that holds the red-files block is from such an account, ask a person.

<setup>

- `ai-sdlc/setup/build.md`
- `ai-sdlc/setup/tracker.md`

</setup>
