# Migration rules of this repository

## Scope

Library code, tests (specs and test helpers) and `tools/scripts` are all in scope. Converting a touched test file is RED work, because test files are frozen for GREEN. RED review checks it. Where a test runner forces raw code, the planner raises a `QUESTION`. Nobody widens the border. The `tools/scripts` group converts last, in the order of the dogfood epic (`ai-sdlc/repository/knowledge/sources.md`). Within it, gate scripts convert one at a time, each with its gate kept green.

## Code migration rules

This is the one place for these rules. The planning, plan-review, RED, RED-review, GREEN and code-review runbooks say what each role does with them.

## Convert on touch

A PR that edits a file not yet converted converts the whole file in the same PR, so the file passes every rule (the full rule set on changed files). The changed-files full lint is the gate. The conversion counts toward the PR size (its added lines). If it would take the PR over the size limit, the file's dogfood child issue (epic), or else a new conversion issue, is pulled forward and merged first, and the feature issue names it on its `Depends on` line. An open PR that touches an unconverted file its plan does not list converts it too. The planner adds the file without a new plan round ("report a lint plan gap", "add files for a plan gap"). New files pass every rule from the start and never join `pending`. A spec change is still a RED commit.

To measure the conversion of a file, read `inputs/changed-lint.txt`. It holds the run of <action>build:changed-lint</action> with one empty line added to each existing file of the plan, or it says that the check did not run. When it did not run, ask for it with a `run-target` request: `ai-sdlc/repository/knowledge/checks.md`. The check reads the uncommitted tree and lists the findings of each changed file. Compare the file count that it prints with your list: "0 files" reads like a pass.

## Convert with our own tools

In a child of the dogfood epic (`ai-sdlc/repository/knowledge/sources.md`), before any hand edit, the converting agent runs `better-effect check --fix` on the child's target files (step 1), then `better-effect check --fix --agent=codex` (or `--agent=claude`) (step 2), then `changed-lint --sweep @better-effect/no-comments <file>...` on the same files (step 3, <action>build:changed-lint-sweep</action>). The two `check --fix` steps must exist first: a dogfood child's plan names `check --fix` step 1 and the agent step on its `Depends on` line until they are merged. The child keeps one commit per step: the step-1 output, the agent-step output, the sweep output, then the hand edits. When the sweep rewrites 0 files, it has no commit. The sweep commit has the trailer `Mechanical-sweep: @better-effect/no-comments` when its author can write a commit body. The `message` of a `change` is one line and cannot hold the trailer. The changed-lint check then lints the files in full. The PR body links the first hand-edit commit (or says there is none). The child PR body carries `DOGFOOD: findings=<n> fixed-by-tool=<n> fixed-by-agent-step=<n> fixed-by-hand=<n> tool-gaps=<#…|none>`. `findings` is the count on the target files before step 1. The comments that the sweep deletes count as `fixed-by-tool`, and `findings` counts them too. Every hand fix that a tool should have made is a tool gap with its own lint or codemod issue, linked from the dogfood epic. `tool-gaps=none` only when there is no such fix.

## Border folder

`airlock(...)` and `unwrap(...)` are called only inside `src/airlocks/**` and in the kernel package. A call anywhere else is a finding. Move it into that folder.

## Proof of no finding

A dogfood child that converts a source file (`packages/*/src` or `tools/scripts`) adds no list entry. The `changed-lint` gate lints a file, with the full rule set without the type-assertion ban and `promise-function-async`, when a PR changes it. The child adds no `dogfood-*.spec.ts` case. The runner runs the `changed-lint` gate before the push, and sends each finding back as a follow-up.

## Every new lint rule or feature lands with a sweep issue under its epic

Every new lint rule or feature lands with a sweep issue under its epic. The sweep converts existing code later. Work that touches old files is never blocked by it.

## Migration in a plan

- Convert on touch applies to every plan. Mark each touched file that is not converted, and plan its whole conversion.
- New files follow every rule from the start.
- Count the conversion in the size estimate. To measure it, read the findings for each file in `inputs/changed-lint.txt`. When that file says that the check did not run, read the log of your `run-target` request for `changed-lint`.
- When the conversion goes over <fact>limits:pr-size</fact>: name the dogfood child of the file on the dependency line instead.
- Plan each `airlock(...)` and `unwrap(...)` call inside `src/airlocks/**` or the kernel package.
- Put a touched test file that is not converted in the list of test files.
- Plan conversions of `tools/scripts` last, in the order of the dogfood epic.
- Plan a gate script as its own conversion, one at a time.
- Where a test runner forces raw code, ask a question.
- A default follows JavaScript and the platform. Where Effect differs, the migration writes an option that keeps the behaviour of Effect. Use an existing option when one can say it. Add a new option only when none can, on the function that the migrated call uses. Each such piece is one row of `packages/lint/src/compat/table.ts`: the row gives the marker, the report entry and the warning of the migrate preset. This is settled, so ask no question about it.
- A recipe uses the JavaScript or platform standard and does not rebuild it. Its page names the limits of the platform function.
- A change in a frozen path that changes no behaviour is a cleanup repair.

<setup>

- `ai-sdlc/repository/setup/build.md`

</setup>
