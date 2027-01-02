# Outside events

- An outside event is a thing that happens outside the repository and that a plan item must wait for. Samples: a release of an outside package, a call of the owner such as "1.0".
- An item that waits for an outside event waits through a tracker dependency. The tracking issue of the event blocks the item: add the effect `add-dependency`. The pick then skips the item.
- One issue tracks one event. It has the label <fact>tracker.labels:kind-tracking</fact>. Its title starts with `event: `. The runner adds the label to a new issue whose title starts with `event: `. A result need not ask for it. The runner refuses the label on a new issue with another title, and it refuses the decision label and the decide state on an event issue.
- The body of the issue names the event and who closes it.
- When the runner can check the event, the title or the body names one check of this list. The runner reads only these exact forms:
  - Title `event: the workflow CI finishes on the current head of PR #<n>`, or the line `Event-check: ci-finished pr=<n>`.
  - Title `event: the CI job <job> passes on head <sha> of PR #<n>`, or the line `Event-check: ci-job-passed pr=<n> head=<sha> job=<job>`.
  - The line `Event-check: main-holds file=<path> line=<whole line of the file>`.
- The line of a check stands alone in the body, outside a code block. Write no shell command: nothing runs it.
- When a check fits, the body also has this exact sentence, alone on its line: `This issue closes by itself when the check says "happened".` It tells the job that nothing else is asked. The rest of the body says nothing about a close, a person, the owner, a wait or a confirmation. When a person must look first, leave the sentence out.
- An event that fits no form stays open until the person or the agent that the body names closes it.
- Reuse an open event issue for the same event. In a worker run, ask for a `search` request with `event:` and the words of the event. In a single-job session, find it with <action>tracker:list-event-issues</action>. Add the effect `file-issue` for a new one only when none is open.
- An event that only the owner can call has the label <fact>tracker.labels:waiting-on-a-person</fact> on the event issue, never on the items. The owner closes the issue.
- An item that waits for an event gets no question and no <fact>tracker.labels:waiting-on-a-person</fact> label.
- The job close-finished closes an event issue when its check says that the event happened, and it posts the evidence. It does so only when the author of the issue is trusted by the rule of the markers, the exact sentence stands in the body, and nothing on the issue is left to read. A question or another comment of a trusted author keeps the issue open for a person, also when an answer follows. A claim, a release and a trace of a run do not.
- It closes an event issue with <fact>tracker.labels:waiting-on-a-person</fact> only when it also has the right `close-owner-wait`. Else a person closes that issue. An issue that somebody opened again stays open.
- An event issue counts for no work limit and is in no worker stage.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
