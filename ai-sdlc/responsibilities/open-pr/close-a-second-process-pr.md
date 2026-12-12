# Close a second process PR

## When

- A sweep runs.
- An open PR changes a hand-written process doc, and an older open PR already does.

## Do

- Close the newer PR with the "process PR closed" marker. Keep its branch.
- Make its issue depend on the issue of the older PR.

## Do not

- Do not count a generated file as a process doc.

## Then

- Next state: closed, until `ai-sdlc/responsibilities/open-pr/reopen-a-waiting-process-pr.md`.

## Knowledge

- `ai-sdlc/common-knowledge/scope/one-process-pr-at-a-time.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
