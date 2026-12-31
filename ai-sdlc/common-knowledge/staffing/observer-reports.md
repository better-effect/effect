# Observer reports

- An observer reports. It never directs a worker or a session. The observers are the sweep, the triage, the watch, the heal pass, the naming pass and the question desk.

## The sweep assigns nothing

- The sweep gives no item to a worker. For each open PR it writes in its sweep note what the PR waits on and its mover. The mover is the stage of its issue, never a worker.
- The sweep tells no session which PR or issue to take. Every eligible worker can pick the PR by the pick order. The first valid claim wins.
- Sample: a PR waits on a code review verdict, and a code reviewer slot is idle. The sweep writes the PR, "waits on: verdict" and "mover: code review" in its note. It sends nothing to the idle reviewer. Another eligible worker claims the PR first. That is correct.

## The watch wakes nobody

- The watch lists each open PR with no activity for longer than <fact>limits:stale-pr</fact>: the PR, its age, what it waits on and its mover. It writes the list in its watch note.
- The watch sends zero session messages. A conflict, a missing verdict or a missing fix does not change this.
- A PR with activity inside the limit is not on the list.
- Sample: a PR has a conflict with the main branch. Its last activity is 2 hours and 1 minute old. The watch lists it with "waits on: conflict". It sends no message to the author or to any session. A PR with activity 30 minutes ago is not on the list.

## No observer launches a session

- No observer starts, wakes, messages, clears or stops a session. No observer takes the lease of a job or starts a pass. Only the runner of a machine starts a session or a run (`ai-sdlc/common-knowledge/team-tools/slots.md`).
- This holds for each file on the path of an observer task. It holds also for a task inside another task, such as the heal pass inside the watch.
- A responsibility or a task on such a path whose steps start, wake, message or stop a session is a fault of the process docs. Report it with the path of the file.
- The one change an observer makes to a branch is the merge of main that `ai-sdlc/responsibilities/open-pr/update-a-branch-that-is-behind.md` names.
- An observer stops no run. It names a stuck run in its note. The runner of each machine stops the stuck runs of its own slots and starts the next run.
- A person starts and stops workers with the runner. This file does not limit a person.

<setup>

- `ai-sdlc/setup/sessions.md`

</setup>
