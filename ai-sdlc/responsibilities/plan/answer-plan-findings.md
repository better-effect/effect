# Answer plan findings

<when>

- Plan review sent the plan back.

</when>

<do>

- Check each finding on the newest main branch before you answer it. A finding can be wrong, or main can have changed.
- Answer each finding in a comment: done, or a 5W1H counter-proposal. The answer comment has no marker. Start it with the line `Plan round <n>: answers to the <stage> round <m> findings`. `<n>` is the round of your next plan ready marker, and `<m>` is the round of the verdict that you answer. `<stage>` is the stage of that verdict: `plan review`, `red review` or `code review`. Count each as `ai-sdlc/common-knowledge/review/round-number.md` says: the two counts are separate and can differ, so `<m>` is not `<n>` minus one. The `ANSWER` marker is the owner's; do not use it.
- A finding marked as a follow-up needs no change in this round. When its fix is small and inside the plan's scope, you may make it; name it in the answer as a follow-up that you took in.
- A finding can ask to fold an open follow-up issue into this plan. When the amended plan covers all of the follow-up, name it in the summary: the list of allowed effects of plan holds no `close-issue`, so a person or the sweep closes it. When the plan covers only a part, keep it open and name in it the part that this plan took.
- When a separate prerequisite change blocks the plan, add the effect `file-issue` for a prerequisite issue and the effect `add-dependency` with that issue as the blocker (the `id` of the `file-issue` effect), and give the prerequisite its own plan and PLAN READY marker. When an open issue is already the prerequisite, for example an issue that a gate waits for, add the effect `add-dependency` with that issue and add no effect `file-issue`. A duty that a decision sets, for example a doc block, never moves to another issue by the plan alone: that skips a check, and a person decides it (`ai-sdlc/common-knowledge/decisions/what-models-never-decide.md`). Ask with a question, or wait on the prerequisite.
- A prerequisite issue that you file needs no claim: it has no stage label, so no worker picks it before your plan ready marker. Place it as `ai-sdlc/common-knowledge/questions/follow-up-work.md` says: the scope label, and a sub-issue of the epic, or of this issue when it has no epic. Give it the priority label of this issue, not the follow-up priority, because it blocks this issue. Write its plan in its body, post its plan ready marker, and add its plan review stage label in the same step. The dependency link and the sub-issue link can both name this issue.
- A spec has no BDD text (`ai-sdlc/repository/knowledge/code.md`). When the plan asks for a BDD header or a Given, When and Then comment in a spec, remove it from the plan in this round, also when no finding names it.
- A finding can name a spec or a test file that GREEN changes. GREEN cannot change a frozen path. The scope of RED and GREEN is in `ai-sdlc/repository/knowledge/scope.md`: move each change of a frozen path to the RED part of the plan.
- Some findings of one verdict can need a person, and the others can be fixed. Fix the others in the issue body, and answer them in the answer comment. Ask the question for the rest as `ai-sdlc/responsibilities/any-stage/ask-a-question.md` says. Add no effect `comment` with a plan ready marker while the question is open: the outcome is `blocked` with the release reason `blocked`. The next plan round starts at the `ANSWER` marker and answers that finding only.
- Fix the plan in the issue body: add the effect `edit-issue-body` with the whole new body in a file of the run folder. Replace the old text. The body holds only the current plan and needs no round header. The round number goes only in the plan ready marker. When earlier rounds left "Round <n> changes" sections in the body, remove them: the answer comments keep that history.
- A finding or a fix can touch a rule that a decision set (a public name, a return shape, a dependency). Search the decision log for it before you answer. When no decision settles it, say so in the answer, so that plan review can ask a person.
- Read `inputs/plan-base-check.txt` of the run folder first. The runner ran <action>build:plan-base-check</action> on the saved body of the issue before your order. The file lists each file of the plan that changed on main since the `Base:` sha, with the PR that changed it. When a finding names the Base, this first run is expected to list files: it shows what the new Base must cover. Run the check again after you change the Base line, with the command of the work order; that second run must list no file. Never use `--issue`: it calls `gh`. When the file says that the check did not run, run it in the scratch worktree with that command, as `ai-sdlc/repository/setup/build.md` says. A measurement of an earlier round whose files the check does not list stays as it is. When it cannot run, use the fallback of `ai-sdlc/responsibilities/plan/hand-off-a-plan.md`.
- Set the `Base:` line to the newest commit of main, not to the sha that a finding names: main can move after the verdict.
- Measure each line anchor of the plan again on the newest main branch. Main can move between rounds. Fix each anchor that moved. When <action>build:plan-base-check</action> lists no file of the plan, a Base refresh needs no new run of a gate: read the anchors and the counts on `origin/main`. Run a gate again in the scratch worktree only for a measurement that reads a listed file. One exception: the check reads only the files of the plan, not the lint rules. Run <action>vcs:changed-since</action> with the Base sha and the folder of the lint rules that `ai-sdlc/repository/knowledge/planning.md` names. When it prints a path, main changed a lint rule or a preset: run <action>build:changed-lint</action> again in the scratch worktree on the files that the plan changes. `inputs/changed-lint.txt` holds the run of the runner on the files of the How section that exist on main.
- For a code measurement, use the scratch worktree that `inputs/measurements.md` names. The runner made it at `origin/main`, installed and built it, and ran the base check and changed-lint in it before your order. Read those files first, and run a measurement again only after you change the plan text. Ask for a scratch worktree with the outcome `needs-input` and the request `scratch-worktree` with the base `origin/main` only when that file says that none was made (`ai-sdlc/common-knowledge/worktree.md`). Do not measure in the worktree of your order. Run the needed gates there, and push nothing from it. This step is an explicit request to run the gates and their tests, also to measure again a count that an earlier round recorded (`ai-sdlc/responsibilities/work/follow-the-orders-in-your-prompt.md`). Measure on the uncommitted tree. To measure <action>build:changed-lint</action> on files that the plan changes but the tree does not, append one empty line to each file. Check that the count in its line `changed-lint: <n> files, <m> findings` equals the count of files that you touched; a lower count means that it skipped some. A commit there runs the hooks, and `--no-verify` is forbidden also for a throwaway commit. A read of the code (show a file, search the text, list a folder) is not a code measurement and needs no worktree: read `origin/main` from the main checkout.
- The runner removes the scratch worktree, and the next round has only what the plan stores. Put each probe script and each table of trial rows that a count of the plan rests on into the issue body, in a collapsed section, or into a comment that the plan links. A later round then runs the same probe and compares the same rows. When a round finds no stored probe, write it again, store it, and name in the answer comment each count that changed.

</do>

<then>

- Next: `ai-sdlc/responsibilities/plan/hand-off-a-plan.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/gates/gates.md`
- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
- `ai-sdlc/common-knowledge/review/critical-and-non-critical-findings.md`
- `ai-sdlc/common-knowledge/review/acceptance-criterion-rewording.md`
- `ai-sdlc/common-knowledge/review/round-number.md`
- `ai-sdlc/repository/knowledge/planning.md`
- `ai-sdlc/common-knowledge/places/decision-log.md`

</knowledge>
