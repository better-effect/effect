# Add the stubs

<when>

- The spec needs a declaration that does not exist yet.

</when>

<contract>

- changes:
  - artifact: the stubs and the generated files, on the work branch.
  - marker: <fact>tracker.markers:plan-gap</fact>, when the runner reports that the test-scope check refuses a listed file.
  - label: the stage label, back to plan, with the plan gap.
- retry: read-back: the files of your worktree before a second write, the comments of the issue before a second post, and the labels of the issue before a swap.
- judgment: model: the declarations and the stubs.

</contract>

<do>

- Add only type declarations and stubs, in the source files that the plan lists.
- When a declaration changes a public API: write the generated API report and a changeset. Write the report with <action>build:api-report-write</action> for each package whose public API changes. Write the doc pages with <action>build:doc-pages</action> and the API map with <action>build:api-map</action> too, and keep what they change for the test commit: their gates fail at RED when the exports change. They are generated files, so the RED scope check allows them. Name them in the RED READY comment.
- The runner runs the `typecheck`, `lint` and `build` targets of each affected project before the push, and sends each failure back as a follow-up. Run no target for the stubs yourself.
- When the runner sends a follow-up for the gate `red-scope` that refuses a file that the plan lists: drop the effect `push` and report a plan gap: add the effect `comment` with the marker <fact>tracker.markers:plan-gap</fact>, and the effect `swap-state-label` from `red` to `plan`, with the row `red-to-plan`. The outcome is `handed-off` with the release reason `handoff`. Ask for the file in the red-files block of the plan.

</do>

<do-not>

- Do not write real logic.
- Do not edit the API report by hand.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/red/prove-the-tests-fail.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/red-scope-check.md`
- `ai-sdlc/repository/knowledge/stubs.md`
- `ai-sdlc/repository/knowledge/scope.md`
- `ai-sdlc/repository/knowledge/checks.md`
- `ai-sdlc/responsibilities/green/report-a-plan-gap.md`

</knowledge>
