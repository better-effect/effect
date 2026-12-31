# Answer plan findings

<when>

- Plan review sent the plan back.

</when>

<do>

- Check each finding on the newest main branch before you answer it. A finding can be wrong, or main can have changed.
- The fix of a finding is a proposal. When it holds code, a message or an order of events, run it as a `patch` or check it against the decision log before you copy it into the plan. When it is wrong, give your own fix in the answer.
- When a finding names one missing form, reader or interruption, go through the whole table of that kind in `ai-sdlc/common-knowledge/planning/plan-sections.md` in this round, and add each other missing row.
- Answer each finding in a comment: done, or a 5W1H counter-proposal. The answer comment has no marker. Start it with the line `Plan round <n>: answers to the <stage> round <m> findings`. `<n>` is the round of your next plan ready marker, and `<m>` is the round of the verdict that you answer. `<stage>` is the stage of that verdict: `plan review`, `red review` or `code review`. Count each as `ai-sdlc/common-knowledge/review/round-number.md` says: the two counts are separate and can differ, so `<m>` is not `<n>` minus one. The `ANSWER` marker is the owner's; do not use it.
- A finding marked as a follow-up needs no change in this round. When its fix is small and inside the plan's scope, you may make it; name it in the answer as a follow-up that you took in.
- A `[note]` line of the verdict needs no answer. Make its change when it concerns the plan.
- A finding can ask to fold an open follow-up issue into this plan. When the amended plan covers all of the follow-up, add the line `Folds #<n>` to the plan in the body, and name it in the answer comment. The follow-up stays open: the list of allowed effects of plan holds no `close-issue`. Its own plan run finds that the merged PR meets its criteria, and verifies it. When the plan covers only a part, keep it open and name in it the part that this plan took.
- When a separate prerequisite change blocks the plan, add the effect `file-issue` for a prerequisite issue and the effect `add-dependency` with that issue as the blocker (the `id` of the `file-issue` effect), and give the prerequisite its own plan and PLAN READY marker. When an open issue is already the prerequisite, for example an issue that a gate waits for, add the effect `add-dependency` with that issue and add no effect `file-issue`. A duty that a decision sets, for example a doc block, never moves to another issue by the plan alone: that skips a check, and a person decides it (`ai-sdlc/common-knowledge/decisions/what-models-never-decide.md`). Ask with a question, or wait on the prerequisite.
- A prerequisite issue that you file needs no claim: it has no stage label, so no worker picks it before your plan ready marker. Place it as `ai-sdlc/common-knowledge/questions/follow-up-work.md` says: the scope label, and a sub-issue of the epic, or of this issue when it has no epic. Give it the priority label of this issue, not the follow-up priority, because it blocks this issue. Write its plan in its body as a draft, and add no stage label. The sweep takes it into planning, and its planner starts from that draft. The dependency link and the sub-issue link can both name this issue.
- A spec has no BDD text (`ai-sdlc/repository/knowledge/code.md`). When the plan asks for a BDD header or a Given, When and Then comment in a spec, remove it from the plan in this round, also when no finding names it.
- A finding can name a spec or a test file that GREEN changes. GREEN cannot change a frozen path. The scope of RED and GREEN is in `ai-sdlc/repository/knowledge/scope.md`: move each change of a frozen path to the RED part of the plan.
- Some findings of one verdict can need a person, and the others can be fixed. Fix the others in the issue body, and answer them in the answer comment. Ask the question for the rest as `ai-sdlc/responsibilities/any-stage/ask-a-question.md` says. Add no effect `comment` with a plan ready marker while the question is open: the outcome is `blocked` with the release reason `blocked`. The next plan round starts at the `ANSWER` marker and answers that finding only.
- Fix the plan in the issue body: add the effect `edit-issue-body` with the whole new body in a file of the run folder. Replace the old text. The body holds only the current plan and needs no round header. The round number goes only in the plan ready marker. When earlier rounds left "Round <n> changes" sections in the body, remove them: the answer comments keep that history.
- A finding or a fix can touch a rule that a decision set (a public name, a return shape, a dependency). Search the decision log for it before you answer. When no decision settles it, say so in the answer, so that plan review can ask a person.
- Read `inputs/plan-base-check.txt` of the run folder first. The file lists each file of the plan that changed on main since the `Base:` sha, with the PR that changed it. When a finding names the Base, this first report is expected to list files: it shows what the new Base must cover. After you change the Base line, the runner runs the check again on the body file of your hand-off: that second run must list no file. A measurement of an earlier round whose files the check does not list stays as it is. When the file says that the check did not run, use the fallback of `ai-sdlc/responsibilities/plan/hand-off-a-plan.md`.
- Refresh the plan against the newest main in each round, also when no finding names it. Do it for each file that `inputs/plan-base-check.txt` lists:
  - Search the file on `origin/main` for the text that the plan names. When the text stands there once and the planned edit still fits, keep the block. Delete an old line number, or correct it.
  - When the text is gone or changed, plan that edit again.
  - When a step writes a count, a digest or a message of that file, measure that value again. Delete a count that no step uses.
  - When main already did a part of the plan, remove that part and name the PR in the Caveats.
- Then set the `Base:` line to the newest commit of main, not to the sha that a finding names: main can move after the verdict.
- When the check lists no file of the plan, a Base refresh needs no new measurement, with one exception: the check does not read the lint rules. To see whether a lint rule changed for your files, ask for a `run-target` request with the target `changed-lint`, the project `tools`, the base `origin/main`, and the planned edits as the `patch`. Its report on the newest main replaces a list of changed rule files.
- For a code measurement, read the reports that the director made: `inputs/measurements.md` names them and the scratch worktree. For a run that they lack, ask the director with a `run-tests` or a `run-target` request (`ai-sdlc/common-knowledge/worktree.md`). Do not measure in the worktree of your order. Run no command yourself: the director runs the specs and the targets and sends the report. A count that an earlier round recorded is measured again the same way. `inputs/changed-lint.txt` holds the changed-lint count of the files that the plan changes. A read of the code (show a file, search the text, list a folder) needs no worktree: read `origin/main` from the main checkout.
- The runner removes the scratch worktree, and the next round has only what the plan stores. Put each probe script and each table of trial rows that a count of the plan rests on into the issue body, in a collapsed section, or into a comment that the plan links. A later round then runs the same probe and compares the same rows. When a round finds no stored probe, write it again, store it, and name in the answer comment each count that changed.

</do>

<then>

- Next: `ai-sdlc/responsibilities/plan/hand-off-a-plan.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/gates/gates.md`
- `ai-sdlc/common-knowledge/planning/plan-sections.md`
- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
- `ai-sdlc/common-knowledge/review/critical-and-non-critical-findings.md`
- `ai-sdlc/common-knowledge/review/acceptance-criterion-rewording.md`
- `ai-sdlc/common-knowledge/review/round-number.md`
- `ai-sdlc/repository/knowledge/planning.md`
- `ai-sdlc/common-knowledge/places/decision-log.md`

</knowledge>
