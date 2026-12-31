# Observer reports

- An observer reports. It never directs a worker or a session. The observers are the sweep, the watch, the heal pass, the naming pass and the question desk.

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

- No observer starts, wakes, messages or restarts a session. No observer turns a scheduled task on. The launch actions are <action>sessions:wake-fresh</action>, <action>sessions:start-inside</action>, <action>sessions:start-outside</action>, <action>sessions:run-now</action>, and <action>sessions:switch-scheduled-task</action> with on.
- This holds for each file on the path of an observer task. It holds also for a task inside another task, such as the heal pass inside the watch.
- A responsibility or a task on such a path whose steps name a launch action is a fault of the process docs. Report it with the path of the file.
- A knowledge file that only lists the actions is no fault.
- The one change an observer makes to a branch is the merge of main that `ai-sdlc/responsibilities/open-pr/update-a-branch-that-is-behind.md` names.
- An observer may stop a stuck run. A stop launches nothing. The scheduler starts the next run: `ai-sdlc/common-knowledge/team-tools/slots.md`.
- A request of a person to start agents is no observer task. That request may use the launch actions. This file does not limit it.

<setup>

- `ai-sdlc/setup/sessions.md`

</setup>
