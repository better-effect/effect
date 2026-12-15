# The sections of a plan

- The plan is the body of the issue. It holds the sections below and the 5W1H block of each file. A `PLAN READY` marker only sums up its round.
- Base: the `origin/main` sha that the plan was measured on, from <action>vcs:read-main-sha</action>. Write the line as `Base: <sha>`, or `**Base:** <sha>`: the sha comes right after the colon. The plan-base check reads only this form. `Base: origin/main <sha>` gives "no Base line". The line starts the line of the body, or follows a list dash. A `>` quote before it, or other words before `Base:`, also give "no Base line". Put the line at the top of the body, before the first section. The check takes the first `Base:` line of the body, so the body holds one `Base:` line only.
- Acceptance criteria: Given, When, Then. One spec case can test each one.
- The criteria include "callers that did not change still work" and "the full check passes".
- How: the complete list of files, test files first. Each file has a 5W1H block.
- Readers: the files that read a changed file: importers, specs that name its exports, project and compiler config entries, generated files. Each one is in the file list, or one line says why it stays green.
- Test ids: give each planned case an id that `ai-sdlc/repository/knowledge/checks.md` allows. A `[B-<id>]` id needs a row in the behaviour ledger, or the behaviour-coverage gate fails. A spec with no ledger rows takes its own prefix.
- Hostile input: for each read of an object that a caller passes, what happens with a proxy, a getter that throws, and a value that changes between two reads.
- Unconverted files: each listed file that does not pass the full rule set yet, with its count of changed-lint findings. Each such file has a conversion block, or the issue depends on its conversion issue.
- Standards and patterns: each standards row that applies, and how.
- The rows that every plan names: `ai-sdlc/repository/knowledge/planning.md`.
- A deviation states its reason and its end condition.
- Code review: the riskiest part of this issue.
- Dependencies: the issues that block this one, as dependencies in the tracker, added with <action>tracker:add-dependency</action>. List only an issue whose merge this plan needs, for example for a file or an export. An open dependency also holds back the plan review. A soft order, such as a sibling issue that is better done first, goes in the Caveats. The body names the spec and decision ids. The tracker shows the issues that this one blocks.
- A system change: the gate that its tests break.
- Name a process rule by its file under `ai-sdlc/`. An id of an older form of the process leads nowhere.
- A finished plan has no template placeholder left.
- The body stays under <fact>limits:issue-body</fact>. When the plan grows past it, shorten the prose and write a repeated command or case title once. Never drop a criterion or a file block.
- Which files RED may change, and what RED may write in them: the RED scope rule in `ai-sdlc/repository/knowledge/scope.md`.

<setup>

- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
