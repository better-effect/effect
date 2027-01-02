# Write a plan

<when>

- You hold the claim on an issue in the plan state.

</when>

<do>

- Read the issue. Read the epic when `inputs/linked-issues/` holds it. When it does not, ask for it with a request `issue` only when a criterion depends on it.
- Before you write How, compare each criterion with the code on `origin/main`. When a merged PR already meets all of them, write no plan: read `ai-sdlc/responsibilities/plan/verify-without-a-change.md`. When the issue asks for no change, write only the conclusion `Not needed`. Neither one needs a file list or a table.
- For a bug: send a throwaway spec that shows it, as the `patch` of a `run-tests` request with the `base` `origin/main`. Put the failing output in the plan. When the spec passes, main no longer has the bug.
- Before you write that a file, a name or a target is gone or exists, search `origin/main` for its name.
- Before you write How, search the decision log for each package, public name and tool that the plan changes (`ai-sdlc/common-knowledge/places/decision-log.md`). For each decision that applies, quote its sentence in Why and name the step that follows it. Check that no later row replaces it. A step that does something else is a question, not a plan.
- Read each architecture section that the issue names. When a path that the issue names does not exist, search for its file name and use the path that you find. Correct the path in the plan. `ai-sdlc/repository/knowledge/sources.md` names the folders that moved.
- Read the code that the change touches.
- Measure with the reports of the director. `inputs/measurements.md` names the scratch worktree and the reports that the director made at `origin/main`. For a measurement that they lack, ask with a `run-tests` or a `run-target` request. A throwaway edit goes into the `patch` of a `run-tests` or a `run-target` request. Run no command yourself, never in the session folder or the main checkout (`ai-sdlc/common-knowledge/worktree.md`).
- Fill every section of the plan in the issue body: add the effect `edit-issue-body` with the whole new body in a file of the run folder. When the body is still the empty issue template, write the plan into the headings of that template. Keep each table of sources that the body already has.
- Work that the plan leaves to a later issue (an `open` row, a deferred part): file it as a follow-up issue, as `ai-sdlc/common-knowledge/questions/follow-up-work.md` says, and name it in the plan.
- When the issue holds a draft table that says which rule or code covers each case, check each row against the code. To run the rule on a case, send a throwaway spec as the `patch` of a `run-tests` request. The director discards it. Correct each wrong row in the plan, and name the change for plan review.
- When the issue is not needed, replace the plan with a short conclusion, as `ai-sdlc/responsibilities/plan/hand-off-a-plan.md` says. Replace only the plan sections: keep the text of the request and its tables of sources above the conclusion.
- For each new public name, option types and default constants included, say in one line why an agent reads it correctly. In the same line name what settles the name: the section "The form of a name" of `ai-sdlc/repository/knowledge/code.md`, an `ANSWER` marker, or a row of the decision log. When nothing settles it, ask before the hand-off: red review stops the tests for such a name.
- Plan a break of existing callers as a break. Add no shim. A backbone type that takes both shapes is no shim: GREEN removes the old shape in the same PR.
- When an acceptance criterion contradicts the issue's Out of scope list or another criterion: plan the reworded form, and give the old and the new text in the plan for plan review. Plan review records an agreed rewording; dropping or weakening a criterion needs a question.

</do>

<do-not>

- Do not edit the spec mirror (`docs/architecture/**`, see `ai-sdlc/repository/knowledge/sources.md`).
- Do not put a process path (`AGENTS.md`, `CLAUDE.md`, `ai-sdlc/`, `.claude/`, `.gemini/`, `ze-factory/jobs/<job>/docs/`) into a product plan. That part is a separate process change: `ai-sdlc/common-knowledge/permissions/roles-and-permissions.md`.
- Do not decide a missing decision yourself. Ask a question.
- Do not leave a template placeholder.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/plan/list-the-files.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/planning/plan-sections.md`
- `ai-sdlc/common-knowledge/planning/names-an-agent-can-read.md`
- `ai-sdlc/common-knowledge/places/decision-log.md`
- `ai-sdlc/repository/knowledge/scope.md`
- `ai-sdlc/repository/knowledge/sources.md`
- `ai-sdlc/common-knowledge/tracker/templates.md`
- `ai-sdlc/common-knowledge/review/acceptance-criterion-rewording.md`
- `ai-sdlc/common-knowledge/questions/follow-up-work.md`
- `ai-sdlc/common-knowledge/worktree.md`

</knowledge>
