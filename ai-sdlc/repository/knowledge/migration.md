# Migration rules of this repository

## Scope

Library code, tests (specs and test helpers) and `tools/scripts` are all in scope. Converting a touched test file is RED work, because test files are frozen for GREEN. RED review checks it. Where a test runner forces raw code, the planner raises a `QUESTION`. Nobody widens the border. The `tools/scripts` group converts last, in the order of the dogfood epic (`ai-sdlc/repository/knowledge/sources.md`). Within it, gate scripts convert one at a time, each with its gate kept green.

## Code migration rules

This is the one place for these rules. The planning, plan-review, RED, RED-review, GREEN and code-review runbooks say what each role does with them.

## Convert on touch

A PR that edits a file not yet converted converts the whole file in the same PR, so the file passes every rule (the full rule set on changed files). The changed-files full lint is the gate. The conversion counts toward the PR size (its added lines). If it would take the PR over the size limit, the file's dogfood child issue (epic), or else a new conversion issue, is pulled forward and merged first, and the feature issue names it on its `Depends on` line. An open PR that touches an unconverted file its plan does not list converts it too. The planner adds the file without a new plan round ("report a lint plan gap", "add files for a plan gap", ). New files pass every rule from the start and never join `pending`. A spec change is still a RED commit.

To measure the conversion of a file, add an empty line at its end in a scratch worktree and run <action>build:changed-lint</action>. The check reads the uncommitted tree and lists the findings of each changed file. Compare the file count that it prints with your list: "0 files" reads like a pass. Then restore the file.

## Convert with our own tools

In a child of the dogfood epic (`ai-sdlc/repository/knowledge/sources.md`), before any hand edit, the converting agent runs `better-effect check --fix` on the child's target files (step 1), then `better-effect check --fix --agent=codex` (or `--agent=claude`). Both tool steps must exist first: a dogfood child's plan names `check --fix` step 1 and the agent step on its `Depends on` line until they are merged. The child keeps one commit per step: the step-1 output, the agent-step output, then the hand edits. The PR body links the first hand-edit commit (or says there is none). The child PR body carries `DOGFOOD: findings=<n> fixed-by-tool=<n> fixed-by-agent-step=<n> fixed-by-hand=<n> tool-gaps=<#…|none>`. `findings` is the count on the target files before step 1. Every hand fix that a tool should have made is a tool gap with its own lint or codemod issue, linked from the dogfood epic. `tool-gaps=none` only when there is no such fix.

## Border folder

`airlock(...)` and `unwrap(...)` are called only inside `src/airlocks/**` and in the kernel package. A call anywhere else is a finding. Move it into that folder.

## Proof of no finding

A dogfood child that converts a source file (`packages/*/src` or `tools/scripts`) adds the path of that file to `tools/scripts/changed-lint-listed.json` in the same PR. The list is a JSON array of repository-relative paths, sorted, with no path twice. The `changed-lint` gate lints every listed file on each run, changed or not. It uses the full rule set without the type-assertion ban and `promise-function-async`. A listed file with an inline disable directive is a finding. The child adds no `dogfood-*.spec.ts` case. A child that converts only test files lists nothing, because the gate lints a test file when a PR changes it. Before the handoff, <action>build:changed-lint</action> must print the line `changed-lint: listed <n> files, 0 findings`.

## Every new lint rule or feature lands with a sweep issue under its epic

Every new lint rule or feature lands with a sweep issue under its epic. The sweep converts existing code later. Work that touches old files is never blocked by it.

## Migration in a plan

- Convert on touch applies to every plan. Mark each touched file that is not converted, and plan its whole conversion.
- New files follow every rule from the start.
- Count the conversion in the size estimate. To measure it, in a scratch worktree, add one line to each touched file, run <action>build:changed-lint</action>, and count the findings for each file.
- When the conversion goes over <fact>limits:pr-size</fact>: name the dogfood child of the file on the dependency line instead.
- Plan each `airlock(...)` and `unwrap(...)` call inside `src/airlocks/**` or the kernel package.
- Put a touched test file that is not converted in the list of test files.
- Plan conversions of `tools/scripts` last, in the order of the dogfood epic.
- Plan a gate script as its own conversion, one at a time.
- Where a test runner forces raw code, ask a question.
- A change there that changes no behaviour is a cleanup repair.

<setup>

- `ai-sdlc/repository/setup/build.md`

</setup>
