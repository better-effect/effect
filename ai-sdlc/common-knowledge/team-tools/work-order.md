# The work order

## What it holds

- The runner writes one work order for each run of a worker. It is two files in the run folder: the data file and the text file. The prompt names the text file.
- "Who you are": the agent id, the model, the vendor and the run id.
- "Where you work": the main clone and its commit, and the worktree with its branch and its base commit. Plan, plan review, decide and merge start with no worktree: read only.
- "What you do": the item, its state, its round, its PR, and the entry file. The entry file is a route, a responsibility or a task. The order also names the route line that the runner took.
- The facts: the stage label, the newest marker, the merge state of the PR, the failed and the running checks, the frozen commit, the independence level of a review, the blockers, and the paused run that this run continues.
- "Your inputs": one file for each read of the tracker, with one sentence about each. When the item names other issues (its blockers, and the numbers in its body and comments), `inputs/linked-issues.json` holds the number, title, state, stage label and newest marker line of each, at most 20. The issues that the newest verdict comment names come first after the blockers, so the limit never cuts them. In plan and plan review, the files `measurements.md`, `plan-base-check.txt` and `changed-lint.txt` hold the measurements that the runner ran in a scratch worktree before the order. Each file starts with its command line and its exit code, or says why the measurement did not run.
- "Rules": rule 1 depends on the kind of the order. An order with a worktree says to work only in the worktree. A read-only order says to change no file of the repository, and to use a scratch worktree only for measurements: the scratch worktree that `inputs/measurements.md` names, or the one that the runner makes for a `scratch-worktree` request.
- "How you answer": the path of the result file and of its schema, and the list of allowed effects. The list holds each kind of effect that the state of the item allows. Use no other kind.
- The scratch worktrees: the runner makes each scratch worktree in the folder `scratch/<run id>` of the folder `.worktrees` of the main clone (a folder inside the data folder of version control breaks the declaration build of a package), and writes one line for it into the file `scratch-worktrees.jsonl` of the run folder: its path, its base and the files of a merge conflict. It makes a new scratch worktree for each base that you ask for, and removes all of them at the end of the run. Use one only for a measurement.
- A follow-up is a new text file of the same run. It names the new input files, the log of a failed gate, or the problems of your result file. Go on from where you stopped, and write the result file again.

## The result file

- The fields: `version`, `runId`, `outcome`, `releaseReason`, `step`, `summary`, `cause`, `expectedRedFailures`, `effects`, `requests` and `trace`. `releaseReason`, `cause`, `expectedRedFailures` and `requests` are optional. The schema file in the run folder gives the type and the limit of each field. The schema allows no other field.
- `step` is the name of the file that you worked in last, without `.md`. It holds only the letters `a` to `z`, digits and dashes.
- `trace` holds `read`, the process files in reading order, and `offPath`, one entry for each guess, search or stop, with the file and what was missing (`ai-sdlc/common-knowledge/tracing/trace-note.md`).

## The outcomes and the release reasons

- `completed`, with the reason `done`: your step closed the issue, or the item needs no more work by any worker.
- `handed-off`, with the reason `handoff`: you posted a ready marker, a verdict, a `DISPUTE` or a `MERGE WITHDRAWN` marker, or you moved the item back to plan after a plan gap. Another worker has the next step.
- `handed-off`, with the reason `waiting`: the next step waits on an answer of a person, on a merge or on a check that still runs, and you posted no ready marker and no verdict.
- `blocked`, with the reason `blocked`: a cause outside the item stops its next step. Name the cause in `cause`, and record it with the effects of the next part.
- `paused`, with no reason: the next step is still yours, and the turn ends before it is done. Commit your work in the worktree first. Write no effect. The runner keeps the claim and continues the item in a new run of your slot, at most <fact>limits:paused-rounds</fact> times.
- `failed`, with the reason `stopped`: you cannot do the step and the cause is in the run, or you may not work the item, or a step needs a command that your session forbids. Name the cause in `cause`. Write no effect.
- `needs-input`, with no reason: a step needs a read that no input file holds. Name each read in `requests`.
- The runner sets `ownership-lost` and `idle` itself. A result never names them.

## The blocked cases

- Blocked by another open issue: the effect `add-dependency` with that issue as the blocker.
- Blocked by an open owner question that another issue tracks, and that issue waits on a person: the effect `add-label` with the label <fact>tracker.labels:waiting-on-a-person</fact> on the item. Name the question and its issue in `summary`. Add no dependency.
- Blocked by an open owner question on the item itself that no other issue tracks: the same label effect. Name the question in `summary`. Add no dependency and file no decision.
- Blocked by an outside event: when an open issue tracks the event, `add-dependency` with it. Otherwise `file-issue` of the event, as `ai-sdlc/common-knowledge/tracker/outside-events.md` says, then `add-dependency` with that new issue as the blocker. Ask no question and add no label.
- Blocked by a question that no open issue tracks: `file-issue` of the decision, then `add-dependency` with that new issue as the blocker. A blocked outcome with no dependency leaves the item in the pick.
- Blocked by a call that only a person makes, and no open issue tracks it: `comment` with the question marker on the item, then the label effect of the second line. File no model decision.

## The effects

- Each effect is one entry of `effects`, in the order of the steps of your files. The runner does them in that order.
- A result holds at most one `push`, one `swap-state-label` and one `close-issue`. A body file is a path inside the run folder, relative to it, with no `..` and no link, and it holds 1 to 65536 bytes. The runner refuses a file that is empty or larger, and it never cuts a file. When a text is larger, shorten it until the file fits: this holds for a plan too. Write the body file before you write the result file. The work order states the cap.
- `push`: a step says "push", or "run the preflight, then push". Commit first. The runner runs the gates of the state, then pushes.
- `comment`: a step says "post the marker", "post the verdict", "post a comment" or "answer on the PR". The fields are `on` (`issue` or `pr`), `marker` and `bodyFile`. `marker` is a key of the markers file, for example `settled` or `plan-ready`, or `none`. It is never the text of a marker. The work order lists the keys that the state of the item allows. The key `none` is for a comment that starts with no marker word. `bodyFile` is a path relative to the run folder, for example `bodies/settled.md`. The first line of that file is the text that the markers file gives for the key, for example `SETTLED by <rule id>: <step>`. Example: `{"kind":"comment","on":"issue","marker":"settled","bodyFile":"bodies/settled.md"}`. A refusal of a marker names the keys that the state allows. `issue` names the issue of the run as a number, or an issue that a `file-issue` effect earlier in the list makes: `{"fromEffect": "<id>"}` with the `id` of that effect. Any other issue number is refused.
- `swap-state-label`: a step says "move the issue to" a state, or "swap the stage label". The fields are `from`, `to` and `row`. `from` and `to` are stage names with no `stage:` prefix, for example `plan-review`: the runner refuses a name with the prefix. The work order gives one example swap for the state of the item, for example `{"kind":"swap-state-label","from":"plan-review","to":"plan","row":"plan-changes"}`. `row` is the key of the row of the transition table. The marker of the event of the row is a `comment` effect earlier in the list, or the event of the row is "None".
- `add-label`, `remove-label`: a step adds or removes a label that is no stage label. The field is `label`, and `issue` for the issue of the run or a new issue (a number of the issue of the run or `{"fromEffect": "<id>"}`). A stage label changes only by `swap-state-label`.
- `edit-issue-body`: a step writes the plan into the issue, or edits the body of the issue. `bodyFile` holds the whole new body.
- `open-pr`: a step opens the draft PR (`draft` true) or the PR (`draft` false). `bodyFile` holds the body. A `push` comes earlier in the list.
- `mark-pr-ready`: a step marks the PR ready.
- `edit-pr-body`: a step edits the PR body or writes the tests-frozen line. `bodyFile` holds the whole new body.
- `review`: a step posts the findings on the lines of the PR. `file` holds the review: the head commit, the event `COMMENT`, the summary and one comment for each line.
- `verdict-status`: a step sets the verdict status. The fields are `state` (`success`, `pending` or `failure`) and `description`. The verdict comment comes earlier in the list. A `success` status is followed at once by the effect `rerun-verdict`.
- `file-issue`: a step files an issue, a decision, an event or a follow-up. The fields are `id`, `title`, `bodyFile`, `labels`, and `parent` for a sub-issue. The `parent` is the issue of the run: any other number is refused.
- `add-dependency`, `remove-dependency`: a step adds or removes a blocker. The field is `blocker`: a number, or `{"fromEffect": "<id>"}` with the `id` of a `file-issue` effect.
- `close-issue`: a step closes the issue. The fields are `reason` (`completed` or `not planned`), `comment`, and `issue` for the issue of the run or a new issue. The comment is `Verified: {{url:<place>}}` for `completed` or `Not needed: {{url:<place>}}` for `not planned`, where `<place>` is the place of the approving verdict `comment` earlier in the list.
- A body file can name an issue that a `file-issue` effect earlier in the list makes: write `{{issue:<id>}}`, with the `id` of that effect. The runner writes `#<n>` in its place. `{{url:<index>}}` stands for the address of the comment that the `comment` effect at that place of the list posted. The first effect of the list has the place 0.
- `queue-pr`, `enqueue-pr`, `update-branch`, `rerun-verdict`, `rerun-failed-jobs` (with `run`) and `dismiss-review` (with `review` and `message`): a step does the action of the same name.
- No effect: a step says "beat", "read the newest claim marker", "check your ownership", "release the claim", "remove your worktree", "write the trace note", "report usage" or "clear your session". The runner does it. A release is the outcome and the release reason of the result.
- No effect: a step reads the issue, the PR, the checks, the dependencies or a failed log. Read the input file. When none holds the read, the outcome is `needs-input`.

## The requests

- `issue` or `pr` with a `number`, `search` with a `query`, `failed-log` with the `run` of the check, and `scratch-worktree` with the `base`: `origin/main`, `issue-branch` or `issue-branch-merged-with-main`.
- A run has at most <fact>limits:input-rounds</fact> rounds of `needs-input`. After that the runner ends it as `failed`.
- A `needs-input` result holds no effect, and the runner refuses it when it holds one. Keep each effect for the result that you write after the inputs come. There is one exception. The pick of a decision has two parts, and you may read the other picks only after your own pick is out. So the first result of a decide run is `needs-input` with exactly two effects, the `comment` of the pick marker and the `add-label` of the picked-by label of your vendor, and one request for the issue itself. The runner posts both, and the next follow-up gives you the comments.

## The checks of the runner

- The runner does an effect only when its kind is in the allowed effects of the work order. It checks each swap against the transition table, and refuses a swap that no row allows.
- It refuses a body file outside the run folder, a first line that is not the text of its marker key, and each `claim`, `released` or `trace` marker. Only the runner writes those.
- It checks the fields of a marker: your agent id in `worker=`, `planner=` or `reviewer=`, your model in `model=`, the round of the order, and in a ready marker the head that the `push` effect of the same list pushed.
- It checks the result file itself: the `runId` is the run id of the order, `failed` and `blocked` have a `cause`, `requests` go only with `needs-input`, and `expectedRedFailures` is set only in a red run. `paused` and `needs-input` have no release reason. Each other outcome has one of its own, as the table above shows.
- The reason of the result is the reason of the row of the swap, when the row names one. When the row releases before the swap, the swap is the last effect of the list. A marker that carries a commit (`tests-ready`, `implementation-ready`, `dispute-accepted`) comes after the `push` effect.
- Write the independence level of a review into the verdict as the facts of the order give it.
- Before a verdict or a ready marker goes out, the runner reads the item again. A new head, a new author marker or a new contributor ends the run as `failed`, with no verdict.
- A refused effect, a failed gate or a wrong result file comes back to you as a follow-up, at most <fact>limits:gate-rounds</fact> times in one run.
- The effects before a refused one stay done. In the next result, put them first again, unchanged and in the same order. The runner knows that they are done and does not do them twice. Change only the refused effect and the effects after it.
- The runner releases the claim at the place that the row of the swap gives. For the rows `plan-handoff`, `red-handoff` and `green-handoff` the release comes before the swap: a reviewer can claim a few seconds after it. For each other row it comes after the swap. The row `code-approve` keeps the claim through the swap and releases with the reason `waiting`.
- A push by the session itself ends the run as `failed`.
