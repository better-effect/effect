# List your candidates

- List the issues of each state that you work: `tracker.list-issues-in-state`.
- Drop each issue that waits on a person.
- Drop each issue with a live claim for its state: `tracker.list-claims`, then the lease in the newest "claim" marker. A claim with a lease in the past does not drop the issue.
- Drop each issue with an open issue on its "Depends on" line.
- Drop each item that you may not work.
- For code review: drop each PR that is a draft or whose checks still run: `tracker.read-pr`.
- Sort what is left by the pick order. Take the first one.
- Do not wait for an agent or a person to give you an item. No one assigns items.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
