# Runner: gates

Package: `ze-factory/domain/gates`. It does the checks that run before a push.

## The local preflight

- Before every push, the runner runs the local preflight from `ai-sdlc/common-knowledge/gates/gates.md`: the affected projects and the repository gates, as PR CI runs them. It does not push a branch that fails it. A worker runs no gate for it: the runner sends each failure back as a follow-up. At RED, the new cases fail on the stubs by design: the preflight passes when only the expected failures of the hand-off fail. RED also runs the type check, the lint and the build of the affected projects, the clean-room check, the test-scope check and the vocabulary check (`ai-sdlc/common-knowledge/commands/red-scope-check.md`). GREEN also runs the clean-room check and the vocabulary check. In the config, a word of the clean-room command that starts with `{present}` names a folder that the check scans only when the worktree holds it: the runner leaves the word out when the folder is absent.
- Before a RED push, the runner runs the affected and repository gates, then check RED scope against the RED head and the approved `red-files` block.
- The runner keeps the claim alive while it runs. A run is hung only when no process of its tree changes in two lists of the tree 5 minutes apart: no new process id and no change in the time of any process.
- The runner runs the preflight in a shell without the token of `tracker:export-token`: a spec of the push checks (`PC-RED-06`) fails when the token is set.
- A spec file can time out in the preflight while the machine is under load, also with the message `Worker did not start within <n>ms`, or a case of a lint spec whose spawned linter ends with `ETIMEDOUT`. The runner reruns only the files that timed out, each alone. A file that passes alone passes the gate: the cause was the load. A file that fails alone fails the gate, and the runner sends a follow-up: the failure is real, so fix it like any other failure. A rerun replaces no other part of the preflight.
- Before the effect `push`, fetch the PR branch and compare its head with the base of the run. Another run can push the same fix while the run works, for example a merge of main that clears a failed check. When the remote head already holds the fix, make no new commit: run the gates on the remote head, and hand off with its sha.
- In a test run of a plan measure or of a throwaway GREEN, rerun the files that timed out with `build:test-files-with-node` in the same way.

## The test-scope check

- The runner runs the check at each RED push. It gives the gate the approved red-files list of the plan. The script reads that list only when `GITHUB_TOKEN`, `GITHUB_REPOSITORY`, `GITHUB_HEAD_REF` and `PR_BODY` are set. The action `build:red-scope-check-with-plan` sets all four in one command: it is the form for a person.
- When the branch does not hold the newest main (`vcs:holds-newest-main` exits 1), run the check from the main checkout on `origin/main` (`vcs:stand-on-main`): the check only reads files, so it needs no worktree. Give it the same RED commit.
- The check uses the newest verdict of the issue that has a line that starts with `stage=plan-review`. When the approving verdict has no such line, add it to that verdict: edit the comment with `tracker:edit-comment` and put the line below `ROUND:`, with the round, reviewer, models and sha that the verdict names. Change nothing else in the verdict. A worker cannot edit a comment, so a worker asks a person.

## The build cache of a clone

All worktrees of one clone share one build cache, `<main repo>/.nx/cache`. The build tool keys an entry on the input files, so a hit in a second worktree means the same inputs already passed. One agent tool sets the cache directory by itself. In any other tool, set it by hand before the first command of the build tool, `build:build-lint-plugin` included:

- `build:set-cache-directory`

Claude Code sets it through the `SessionStart` hook in `.claude/settings.json`. Codex, Gemini and a plain shell do not. The runner sets it for each session, each gate and each prepare step.

- The runner runs the gates of one slot at a time. A second slot that asks for a push waits until the gates of the first end: two preflights at the same time make specs time out.
- A command of the runner gets `FORCE_COLOR=0` and never `NO_COLOR`. Nx sets `FORCE_COLOR` for its tasks, and Node prints a warning into stderr when both are set: that warning fails a spec that compares stderr.
