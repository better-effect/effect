# The sections of a plan

- The plan is the body of the issue. It holds the sections below and the 5W1H block of each file. A `PLAN READY` marker only sums up its round. A code review on #1851 searched for the approved plan (14 Dec).
- Base: the `origin/main` sha that the plan was measured on, from <action>vcs:read-main-sha</action>. Write the line as `Base: <sha>`, or `**Base:** <sha>`: the sha comes right after the colon. The plan-base check reads only this form. `Base: origin/main <sha>` gives "no Base line". The line starts the line of the body, or follows a list dash. A `>` quote before it, or other words before `Base:`, also give "no Base line".
- Acceptance criteria: Given, When, Then. One spec case can test each one. Number them. A new criterion takes the number after the highest. Do not renumber a criterion and do not reuse a removed number: verdicts, answers and specs refer to a criterion by its number (#2025).
- The criteria include "callers that did not change still work" and "the full check passes".
- How: the complete list of files, test files first. Each file has a 5W1H block.
- Readers: the files that read a changed file: importers, specs that name its exports, project and compiler config entries, generated files. Each one is in the file list, or one line says why it stays green.
- Test ids: give each planned case an id that `ai-sdlc/common-knowledge/commands/spec-files.md` allows. A `[B-<id>]` id needs a row in the behaviour ledger, or the behaviour-coverage gate fails. A spec with no ledger rows takes its own prefix.
- Hostile input: for each read of an object that a caller passes, what happens with a proxy, a getter that throws, and a value that changes between two reads (PC-053).
- Unconverted files: each listed file that does not pass the full rule set yet, with its count of changed-lint findings. Each such file has a conversion block, or the issue depends on its conversion issue.
- Standards and patterns: each standards row that applies, and how.
- Always name the rows ST-21 (Issues: one issue, one concern, one PR), ST-22 (Conventional Commits), ST-46 (Banned languages and frameworks: clean room), EA-01 (order of precedence) and PC-121 (meaningful names). `docs/architecture/arc42/G0.md` gives the ST rows and EA-01; `docs/architecture/arc42/G8-platform-conventions.md` gives the EA and PC rows.
- A deviation states its reason and its end condition.
- Code review: the riskiest part of this issue.
- Dependencies: the issues that block this one, as dependencies in the tracker, added with <action>tracker:add-dependency</action>. List only an issue whose merge this plan needs, for example for a file or an export. An open dependency also holds back the plan review. A soft order, such as a sibling issue that is better done first, goes in the Caveats. A decision issue whose answer is already on the item is no dependency, also when the decision issue stays open: the plan needs the answer, not a merge. Name the answer with its link and its decision id next to the spec and decision ids, not in the Dependencies (#355). The body names the spec and decision ids. The tracker shows the issues that this one blocks.
- A system change: the gate that its tests break.
- Measurements: the command or the script that gave each count of the plan. When the script is not committed, put its full text in the plan, under the count, so that a later round can run it again (#2025).
- Name a process rule by its file under `ai-sdlc/`. Old ids, such as a row of the process PR, a section of `AGENTS.md` or `docs/process.md`, no longer lead anywhere.
- A finished plan has no template placeholder left.

<setup>

- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
