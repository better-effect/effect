# Write a plan

<when>

- You hold the claim on an issue in the plan state.

</when>

<do>

- Read the issue and its epic.
- Read each architecture section that the issue names. When a path that the issue names does not exist, search for its file name and use the path that you find. Correct the path in the plan. `ai-sdlc/repository/knowledge/sources.md` names the folders that moved.
- Read the code that the change touches.
- Measure with the reports of the director. `inputs/measurements.md` names the scratch worktree and the reports that the director made at `origin/main`. For a measurement that they lack, ask with a `run-tests` or a `run-target` request. A throwaway edit goes into the `patch` of a `run-tests` or a `run-target` request. Run no command yourself, never in the session folder or the main checkout (`ai-sdlc/common-knowledge/worktree.md`).
- Fill every section of the plan in the issue body: add the effect `edit-issue-body` with the whole new body in a file of the run folder. When the body is still the empty issue template, write the plan into the headings of that template. Keep each table of sources that the body already has.
- Work that the plan leaves to a later issue (an `open` row, a deferred part): file it as a follow-up issue, as `ai-sdlc/common-knowledge/questions/follow-up-work.md` says, and name it in the plan.
- When the issue holds a draft table that says which rule or code covers each case, check each row against the code. To run the rule on a case, send a throwaway spec as the `patch` of a `run-tests` request. The director discards it. Correct each wrong row in the plan, and name the change for plan review.
- When the issue is not needed, replace the plan with a short conclusion that gives the reason and the decision it rests on. Replace only the plan sections: keep the text of the request and its tables of sources above the conclusion.
- For each new public name, say in one line why an agent reads it correctly.
- Plan a break of existing callers as a break. Add no shim. A backbone type that takes both shapes is no shim: GREEN removes the old shape in the same PR.
- When an acceptance criterion contradicts the issue's Out of scope list or another criterion: plan the reworded form, and give the old and the new text in the plan for plan review. Plan review records an agreed rewording; dropping or weakening a criterion needs a question.

</do>

<do-not>

- Do not edit the spec mirror (`docs/architecture/**`, see `ai-sdlc/repository/knowledge/sources.md`).
- Do not decide a missing decision yourself. Ask a question.
- Do not leave a template placeholder.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/plan/list-the-files.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/planning/plan-sections.md`
- `ai-sdlc/common-knowledge/planning/names-an-agent-can-read.md`
- `ai-sdlc/repository/knowledge/scope.md`
- `ai-sdlc/repository/knowledge/sources.md`
- `ai-sdlc/common-knowledge/tracker/templates.md`
- `ai-sdlc/common-knowledge/review/acceptance-criterion-rewording.md`
- `ai-sdlc/common-knowledge/questions/follow-up-work.md`
- `ai-sdlc/common-knowledge/worktree.md`

</knowledge>
