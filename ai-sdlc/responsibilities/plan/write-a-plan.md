# Write a plan

<when>

- You hold the claim on an issue in the plan state.

</when>

<do>

- Read the issue and its epic.
- Read each architecture section that the issue names. When a path that the issue names does not exist, search for its file name and use the path that you find. Correct the path in the plan. The conversion docs moved from `docs/architecture/conversion/` to `docs/conversion/`, and 12 open issues still name the old folder (#1230, 15 Dec).
- Read the code that the change touches.
- Run each command on the code, a measurement too, in a worktree of your claim, never in the session folder or the main checkout (`ai-sdlc/common-knowledge/worktree.md`). A planner measured in its session worktree (#3200, 13 Dec).
- Fill every section of the plan in the issue body. When the body is still the empty issue template, write the plan into the headings of that template. Keep each table of sources that the body already has.
- Work that the plan leaves to a later issue (an `open` row, a deferred part): file it as a follow-up issue, as `ai-sdlc/common-knowledge/questions/follow-up-work.md` says, and name it in the plan.
- When the issue holds a draft table that says which rule or code covers each case, check each row against the code. Run the rule on the case in a throwaway spec, then remove the spec. Correct each wrong row in the plan, and name the change for plan review.
- When the issue is not needed, replace the plan with a short conclusion that gives the reason and the decision it rests on. Replace only the plan sections: keep the text of the request and its tables of sources above the conclusion. A run on #2137 had to guess whether the conclusion replaces the whole body (14 Dec).
- For each new public name, say in one line why an agent reads it correctly.
- Plan a break of existing callers as a break. Add no shim.
- When an acceptance criterion contradicts the issue's Out of scope list or another criterion: plan the reworded form, and give the old and the new text in the plan for plan review. Plan review records an agreed rewording; dropping or weakening a criterion needs a question.

</do>

<do-not>

- Do not edit the spec mirror (`docs/architecture/**`, see `ai-sdlc/common-knowledge/sync/files.md`).
- Do not decide a missing decision yourself. Ask a question.
- Do not leave a template placeholder.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/plan/list-the-files.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/planning/plan-sections.md`
- `ai-sdlc/common-knowledge/planning/names-an-agent-can-read.md`
- `ai-sdlc/common-knowledge/scope/breaking-changes-are-allowed.md`
- `ai-sdlc/common-knowledge/standards.md`
- `ai-sdlc/common-knowledge/tracker/templates.md`
- `ai-sdlc/common-knowledge/review/acceptance-criterion-rewording.md`
- `ai-sdlc/common-knowledge/questions/follow-up-work.md`
- `ai-sdlc/common-knowledge/worktree.md`

</knowledge>
