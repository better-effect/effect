# Answer plan findings

<when>

- Plan review sent the plan back.

</when>

<do>

- Check each finding on the newest main branch before you answer it. A finding can be wrong, or main can have changed.
- Answer each finding in a comment: done, or a 5W1H counter-proposal. The answer comment has no marker. Start it with the line `Plan round <n>: answers to the plan review round <m> findings`. `<n>` is the round of your next plan ready marker, and `<m>` is the round of the verdict that you answer. Count each as `ai-sdlc/common-knowledge/review/round-number.md` says: the two counts are separate and can differ, so `<m>` is not `<n>` minus one. The `ANSWER` marker is the owner's; do not use it.
- A finding can offer two or more fixes. Choose one, and name in the answer the fix that you chose and the reason. A finding can ask for a value that the verdict does not give, for example the exact test selection of the review. Choose the value, write in the plan the command that gives it, and say in the answer that the verdict named none. Do not stop the round for it.
- A new acceptance criterion takes the next free number, after the last criterion. Do not number the existing criteria again: the plan, the verdicts and the answers quote their numbers.
- A finding marked as a follow-up needs no change in this round. When its fix is small and inside the plan's scope, you may make it; name it in the answer as a follow-up that you took in. When the reviewer filed that follow-up as an issue, handle the issue as the next line says for a fold-in.
- A finding can ask to fold an open follow-up issue into this plan. When the amended plan covers all of the follow-up, close the follow-up with <action>tracker:close-as-not-needed</action> and the link of the verdict. When the plan covers only a part, keep it open and name in it the part that this plan took.
- When a separate prerequisite change blocks the plan, file a prerequisite issue, add it as a dependency of this issue with <action>tracker:add-dependency</action>, and give the prerequisite its own plan and PLAN READY marker. When an open issue that exists already is the prerequisite, for example a change of a gate, add only the dependency. Then hand off this plan as usual, with its plan ready marker, not with a release as `blocked`. Plan review does not take the line while the prerequisite is open (`ai-sdlc/common-knowledge/claiming/pickable.md`). Name the prerequisite in the answer comment.
- A plan can cite a process file that main no longer holds. Find where its text went with <action>vcs:find-removed-file</action>. A line `R<score>` names the new path. A line `D` means that the text moved into other files: read the old text with <action>vcs:show-old-file</action>, and find the new file with <action>vcs:find-text-on-main</action> and one sentence of the old text. Fix each such cite in the plan.
- A spec has no BDD text (`ai-sdlc/repository/knowledge/code.md`). When the plan asks for a BDD header or a Given, When and Then comment in a spec, remove it from the plan in this round, also when no finding names it.
- Fix the plan in the issue body. Replace the old text. The body holds only the current plan and needs no round header. The round number goes only in the plan ready marker. When earlier rounds left "Round <n> changes" sections in the body, remove them: the answer comments keep that history.
- A finding or a fix can touch a rule that a decision set (a public name, a return shape, a dependency). Search the decision log for it before you answer. When no decision settles it, say so in the answer, so that plan review can ask a person.
- This step is an explicit request to run each test, build and check that a finding or the plan names. A rule of your session against test runs does not stop it.
- Run <action>build:plan-base-check</action> first: it lists each file of the plan that changed on main since the `Base:` sha, with the PR that changed it. When a finding names the Base, this first run is expected to list files: it shows what the new Base must cover. Run it again after you change the Base line; that second run must list no file. When it cannot run, use the fallback of `ai-sdlc/responsibilities/plan/hand-off-a-plan.md`.
- Set the `Base:` line to the newest commit of main, not to the sha that a finding names: main can move after the verdict.
- Measure each line anchor of the plan again on the newest main branch. Main can move between rounds. Fix each anchor that moved. When <action>build:plan-base-check</action> lists no file of the plan, a Base refresh needs no new run of a gate: read the anchors and the counts on `origin/main`. Run a gate again in the scratch worktree only for a measurement that reads a listed file. A measurement of an earlier round stands when <action>build:plan-base-check</action> lists none of its files: measure again only the cases that this round adds or changes, also when the throwaway of the earlier round is gone. Say in the plan which measurements are new and which stand.
- For a code measurement, use a detached scratch worktree on `origin/main`, named `.worktrees/plan-<n>-scratch` (`ai-sdlc/common-knowledge/worktree.md`), also when the session itself runs in a linked worktree. Do not measure in the session worktree. Set it up as `ai-sdlc/common-knowledge/worktree.md` says: <action>build:install</action>, <action>build:build-lint-plugin</action>, and <action>build:build-core</action> when a spec imports the core package. Run the needed gates, then remove the worktree without pushing it. Measure on the uncommitted tree. To measure <action>build:changed-lint</action> on files that the plan changes but the tree does not, append one empty line to each file. Check that the count in its line `changed-lint: <n> files, <m> findings` equals the count of files that you touched; a lower count means that it skipped some. A commit there runs the hooks, and `--no-verify` is forbidden also for a throwaway commit. A read of the code (show a file, search the text, list a folder) is not a code measurement and needs no worktree: read `origin/main` from the main checkout.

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
