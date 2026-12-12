# A gate fails only in files that match origin/main

. Do these steps before `ai-sdlc/responsibilities/any-stage/ask-a-question.md`:

1. Run `git fetch origin` and `git merge origin/main`. Never rebase.
2. Run the full local preflight again.
3. If the failure is gone, continue. Ask no question.
4. If the failure stays, find the open `priority:hotfix` issue for it. If there is none, file one ([DL-405](https://github.com/better-effect/effect/issues/2606)). Add `Depends on #<hotfix>` to your issue. Release the claim and take other work.

A `QUESTION` about a gate failure carries the line `merged origin/main <sha>, failure persists` (`ai-sdlc/common-knowledge/questions/`).
