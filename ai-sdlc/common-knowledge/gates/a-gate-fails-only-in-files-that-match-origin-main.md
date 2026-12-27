# A gate fails only in files that match origin/main

When a gate fails only in files that match `origin/main`, do these steps before "ask a question". A fault in the code of the gate itself is such a failure too. A red or green worker makes no merge: the runner merges main into the branch before a run, when the merge has no conflict.

1. Ask for the failing spec or target on the newest main: a `run-tests` or a `run-target` request with the `base` `origin/main`.
2. It passes there: main repaired it after your base. Send your `change`, so that no work is lost. Then the outcome is `paused`. The runner keeps the claim, and the next run starts with main merged. Ask no question.
3. It fails there too: find the open <fact>tracker.labels:priority-hotfix</fact> issue for it. If there is none, add the effect `file-issue` for the failure with the label `priority:P1`. The runner refuses the hotfix label on a new issue: a person or the intake gives that priority. Say in the body that the failure is on `origin/main`. Add the effect `add-dependency` with that issue as the blocker (the number, or the `id` of the `file-issue` effect). Add no effect `push`. The outcome is `blocked` with the release reason `blocked`.

A `QUESTION` about a gate failure carries the line `merged origin/main <sha>, failure persists`, with the sha of main in the report of step 1 (`ai-sdlc/common-knowledge/questions/`).

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
