# The sections of a plan

- The plan is the body of the issue. It holds the sections below and the 5W1H block of each file. A `PLAN READY` marker only sums up its round.
- The body holds only the current plan. It has no round header, no "Round <n> changes" section and no text that a later round replaced. The comments of the item hold what each round changed and why: the answer comments, the plan ready comments and the verdicts. A measurement that still holds stays in the body, with the sha that it ran on.
- Base: the `origin/main` sha that the plan was measured on, from <action>vcs:read-main-sha</action>. Write the line as `Base: <sha>`, or `**Base:** <sha>`: the sha comes right after the colon. The plan-base check reads only this form. `Base: origin/main <sha>` gives "no Base line". The line starts the line of the body, or follows a list dash. A `>` quote before it, or other words before `Base:`, also give "no Base line".
- Acceptance criteria: Given, When, Then. One spec case can test each one. Number them. A new criterion takes the number after the highest. Do not renumber a criterion and do not reuse a removed number: verdicts, answers and specs refer to a criterion by its number.
- The criteria include "callers that did not change still work" and "the full check passes".
- Write each criterion with its When. The full check is: **Given** the PR, **when** the full check runs, **then** every gate passes. When the issue text has a criterion with no When, add it. That is a change of form and needs no marker.
- Spec rules: when the plan cites one rule of a numbered list in `docs/specs/`, such as `S-<area>-<n>`, read the other rules of that area. Name each one that speaks of the changed function, with its criterion, or with the issue that owns it.
- How: the complete list of files, test files first. Each file has a 5W1H block. The heading of a block is `### <path>`, with the full path and nothing after it. A new file has ` (new)` after the path. The runner measures only the files of such headings.
- Name a place in a file by its text: a function name, a test id or a quoted line. Do not name it by a line number alone, because main moves it. Give a count of cases, lines or files only when a step writes or uses it.
- Backbone: what RED commits before the tests. Name each new type and each stub. For each changed type of an existing function, give the old type, the backbone type that takes both shapes, and the final type. Name each caller of the old shape: RED moves the test callers, and GREEN moves the other callers and removes the old shape. Name the run that shows that the backbone compiles with every caller. When the change needs no backbone, say so.
- Readers: the files that read a changed file. Each one is in the file list, or one line says why it stays green. Search the repository for each kind:
  - each file that imports a changed or removed name, also through a barrel file or a re-export;
  - each spec that pins a changed text, count, list, hash or import;
  - each spec, script or config that holds the path of a changed file, or the path of its folder;
  - each generated file that is built from a changed file;
  - for a new file, each config that names a file beside it.
- Test ids: give each planned case an id that `ai-sdlc/repository/knowledge/checks.md` allows. A `[B-<id>]` id needs a row in the behaviour ledger, or the behaviour-coverage gate fails. A spec with no ledger rows takes its own prefix. Search all spec files on `origin/main` for each new id and prefix: the id must be free, and one id names one case. Write the final number, not a placeholder.
- Hostile input: one row for each object that the code reads and did not create. Samples: an argument of an exported function, an options object, a member of an injected port or store, an iterator result, a decoded value. The row says how many times each field is read, and what happens with a proxy, a getter that throws, a value that changes between two reads, `null`, and a field that is present and not usable. That our own code is the usual caller is no reason to leave out a parameter of an exported function. A private function that gets only values that this code created needs no row.
- Input forms: for a change that reads source code, types, a document, a config or command arguments. One row for each form that the input can have, with the result (handled, reported, or out of scope with the reason) and its test id.
  - Code and types: a renamed, a namespace and a type-only import or export; a local name that hides the matched name; a computed or qualified name; a class or interface base; a union; an optional member; parentheses; a nested or repeated form.
  - Text and arguments: an empty value, a suffix, a repeated group, a quoted path, CRLF. Input that the reader does not understand is an error that names the line, never a skipped line.
- Near misses: for each new matcher, selector, classifier or state check, name the inputs that look the same and need another result, and the test id of each. Samples: a name of another scope, a value that the caller made, an entry that is missing and not empty, a second config that selects the same file.
- Interruptions: for a change that waits, writes, retries or keeps state. One row for each wait and each write, with the result and the test id:
  - the signal aborts during it;
  - it fails after an earlier write succeeded, or one part of a batch fails;
  - the process stops right after it and starts again, or the same step runs a second time;
  - another caller, listener or process changes the same state before it ends. Check the owner or the state again after the last wait and before the write.
- A failed read never has the same result as "not found".
- A table that does not apply to the change is one line: its name and `none`, with the reason.
- A plan with no RED work holds the exact line `RED files: none`. The runner reads these words.
- Unconverted files: each listed file that does not pass the full rule set yet, with its count of changed-lint findings. When the check did not run, ask for it. When it still gives no count, write `not measured` with the reason. Each such file has a conversion block, or the issue depends on its conversion issue.
- Standards and patterns: each standards row that applies, and how.
- The rows that every plan names: `ai-sdlc/repository/knowledge/planning.md`.
- A deviation states its reason and its end condition.
- Code review: the riskiest part of this issue.
- Dependencies: the issues that block this one, as dependencies in the tracker, added with the effect `add-dependency`. List only an issue whose merge this plan needs, for example for a file or an export. An open dependency also holds back the plan review. A soft order, such as a sibling issue that is better done first, goes in the Caveats. A decision issue whose answer is already on the item is no dependency, also when the decision issue stays open: the plan needs the answer, not a merge. Name the answer with its link and its decision id next to the spec and decision ids, not in the Dependencies. The body names the spec and decision ids. The tracker shows the issues that this one blocks.
- A system change: the gate that the change touches, and the backbone form that keeps it running (`ai-sdlc/common-knowledge/pipeline/system-change.md`).
- Measurements: the command or the script that gave each count of the plan. When the script is not committed, put its full text in the plan, under the count, so that a later round can run it again.
- Name a process rule by its file under `ai-sdlc/`. An id of an older form of the process leads nowhere.
- A finished plan has no template placeholder left.

<setup>

- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
