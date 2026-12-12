# Decisions: scope and size of a change

- DL-277 (#1700): a verify-only issue closes without a PR on a confirmed "verified" marker.
- DL-328 (#2104): an issue that another merged PR delivered closes the same way.
- DL-218 (#1128): the size counts added lines only. Aim for at most 1000. The hard limit is 2000. Deleted lines are free.
- DL-258 (#1477): generated code is not counted. A path is generated only when a repo generator writes it and a gate keeps it fresh.
- DL-296 (#1954): lines of `.spec.ts` files are not counted.
- DL-223 (#1309): formatter-only re-indentation is its own commit with the trailer `Formatter-only: true`. It is sized without whitespace.
- DL-359: a pure rename is one commit by one worker, with one `Rename-only` trailer for each name. It is not counted.
- DL-462: a generated path does not take the slot of the one process PR.
- DL-367: when RED declarations change a public API, RED commits the regenerated API report and a changeset.
- DL-276 (#1698): a stub calls the kernel `notImplemented()`. The file list of a plan grows by a conversion file that the planner adds.
- DL-293 (#1903): every project imports `notImplemented` from `@better-effect/kernel`.
- DL-256 (#1438): GREEN may go beyond the file list for a move-only split and for stale generator output.
- DL-288 (#1738): the file list grows by a one-line addition that follows a written convention.
- DL-419 (#2721): a system change breaks a push gate that checks it. RED commits locally. GREEN carries those commits and pushes once.
