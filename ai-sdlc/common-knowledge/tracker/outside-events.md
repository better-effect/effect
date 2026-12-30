# Outside events

- An outside event is a thing that happens outside the repository and that a plan item must wait for. Samples: a release of an outside package, a call of the owner such as "1.0".
- An item that waits for an outside event waits through a tracker dependency. The tracking issue of the event blocks the item: add the effect `add-dependency`. The pick then skips the item.
- One issue tracks one event. It has the label <fact>tracker.labels:kind-tracking</fact>. Its title starts with `event: `.
- The body of the issue names the event and who closes it.
- When a command can check the event, the body also holds that one command and the result that means "happened".
- Reuse an open event issue for the same event. In a worker run, ask for a `search` request with `event:` and the words of the event. In a single-job session, find it with <action>tracker:list-event-issues</action>. Add the effect `file-issue` for a new one only when none is open.
- An event that only the owner can call has the label <fact>tracker.labels:waiting-on-a-person</fact> on the event issue, never on the items. The owner closes the issue.
- An item that waits for an event gets no question and no <fact>tracker.labels:waiting-on-a-person</fact> label.
- The sweep runs the check command of each open event issue that has one. When the result means "happened", it closes the issue with the output: <action>tracker:close-event</action>.
- An event issue counts for no work limit and is in no worker stage.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
