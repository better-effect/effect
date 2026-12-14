# Migration in a plan

- #980 and #877 merged on 4 Dec: convert on touch applies to every plan. Mark each touched file that is not converted, and plan its whole conversion. Two runs had to guess this from the state of the issues (#355 and #1851, 14 Dec).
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

- `ai-sdlc/setup/build.md`

</setup>
