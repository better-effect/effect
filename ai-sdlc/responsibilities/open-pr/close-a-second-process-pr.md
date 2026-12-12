# Close a second process PR

<when>

- A sweep runs.
- An open PR changes a hand-written process doc, and an older open PR already does.

</when>

<do>

- Close the newer PR with the <fact>tracker.markers:process-pr-closed</fact> marker. Keep its branch.
- Make its issue depend on the issue of the older PR.

</do>

<do-not>

- Do not count a generated file as a process doc.

</do-not>

<then>

- Next state: closed, until `ai-sdlc/responsibilities/open-pr/reopen-a-waiting-process-pr.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/scope/one-process-pr-at-a-time.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`

</knowledge>
