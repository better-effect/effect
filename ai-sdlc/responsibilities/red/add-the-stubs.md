# Add the stubs

<when>

- The spec needs a declaration that does not exist yet.

</when>

<do>

- Add only type declarations and stubs, in the source files that the plan lists.
- When a declaration changes a public API: commit the generated API report and a changeset. Write the report with <action>build:api-report-write</action> for each package whose public API changes. Write the doc pages with <action>build:doc-pages</action> and the API map with <action>build:api-map</action> too, and commit what they change: their gates fail at RED when the exports change. They are generated files, so the RED scope check allows them. Name them in the RED READY comment. A RED run on #3135 had to guess whether a changed doc page belongs to RED (14 Dec).
- Check the stubs with the `typecheck` and `lint` targets of each changed project (<action>build:run-targets</action>). The `typecheck` target builds the source and the spec files of the project. The `lint` target reports unused declarations and imports. A RED run looked for other commands for both (#3165, 14 Dec).
- When the test-scope check refuses a file that the plan lists: report a plan gap, and ask for the file in the red-files block of the plan.

</do>

<do-not>

- Do not write real logic.
- Do not edit the API report by hand.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/red/prove-the-tests-fail.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/stubs.md`
- `ai-sdlc/common-knowledge/pipeline/red-scope.md`
- `ai-sdlc/common-knowledge/commands/generators.md`
- `ai-sdlc/common-knowledge/commands/red-scope-check.md`
- `ai-sdlc/responsibilities/green/report-a-plan-gap.md`

</knowledge>
