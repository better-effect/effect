# Migration in a plan

- Before #980 and #877 merge: list each touched file that is not converted. Convert none. Add no dependency for them.
- New files follow every rule from the start.
- After they merge: mark each listed file that is not converted, and plan its whole conversion.
- Count the conversion in the size estimate. To measure it, in a scratch worktree, add one line to each touched file, run <action>build:changed-lint</action>, and count the findings for each file.
- When the conversion goes over <fact>limits:pr-size</fact>: name the dogfood child of the file on the dependency line instead.
- Plan each `airlock(...)` and `unwrap(...)` call inside `src/airlocks/**` or the kernel package.
- Put a touched test file that is not converted in the list of test files.
- Plan conversions of `tools/scripts` last, in the order of the dogfood epic.
- Plan a gate script as its own conversion, one at a time.
- A dogfood child depends on #698 and #1143 until they merge.
- Where a test runner forces raw code, ask a question.
- A change there that changes no behaviour is a cleanup repair.

<setup>

- `ai-sdlc/setup/build.md`

</setup>
