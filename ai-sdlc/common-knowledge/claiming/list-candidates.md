# List your candidates

- List the issues of each state that you work: <action>tracker:list-issues-in-state</action>.
- Drop each issue that waits on a person.
- Drop each issue with a live claim for its state: <action>tracker:list-claims</action>, then the lease in the newest <fact>tracker.markers:claim</fact> marker. A claim with a lease in the past does not drop the issue.
- Drop each issue with an open issue on its "Depends on" line. The line starts with `**Depends on:**` in the issue body. It can name several issues. Read the state of each named issue with <action>tracker:read-issue-state</action>. Do not list all open issues to find them: there are more than 1000.
- Drop each item that you may not work.
- For code review: drop each PR that is a draft or whose checks still run: <action>tracker:read-pr</action>.
- Sort what is left by the pick order. Take the first one.
- Do not wait for an agent or a person to give you an item. No one assigns items.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
