# Limits

- This file holds the limits of code quality, the times and the retries. No limit holds back work by a count: `ai-sdlc/common-knowledge/claiming/wip-limits.md`.

- `pr-size`: PR size. Aim for at most 1000 added lines. The hard limit is 2000 added lines. Lines of `.spec.ts` files and of generated files are not counted. Deleted lines are free. The label `epic-merge` on a pull request lifts the hard limit for that pull request; only the owner sets it.
- `module-lines`: A module has at most 400 lines. Count the lines of the file as the formatter writes it: run <action>build:format-files</action> on the file first. The limit also holds for a spec file, a test helper and a data table. Split the file; add no exception.
- `process-file-lines`: A file in the process docs has at most 400 lines.
- `log-rotation`: A log issue rotates at 2000 comments, 80% of the tracker limit of 2500.
- `sweep-note-lines`: A sweep note has at most 12 lines.
- `lease`: A claim lease is 30 minutes. It starts again at each beat.
- `beat`: Beat at least every 5 minutes.
- `silence`: A session is silent after 15 minutes without activity.
- `dispute-round`: From round 2, a finding that the author disputes, or that repeats, becomes a question for two models.
- `sweep`: The sweep runs every 5 minutes.
- `watch`: The watch runs every 15 minutes. The sweep note must be younger than 20 minutes. The watch note must be younger than 45 minutes.
- `triage`: The triage runs every 5 minutes.
- `questions`: The questions job runs every 15 minutes.
- `pr-care`: The pr-care job runs every 15 minutes.
- `close-finished`: The close-finished job runs every 30 minutes.
- `main-care`: The main-care job runs every 10 minutes.
- `heal`: The heal pass runs every 60 minutes.
- `polish`: The polish pass runs every 360 minutes.
- `active-run`: An active run is stuck when it is older than 120 minutes and its slot holds no claim with a beat younger than the silence limit.
- `hung-tool`: A run is hung in a tool when a tool call has no result for 40 minutes. The report tool applies it.
- `hung-model`: A run is hung at the model when no event follows a prompt or a tool result for 10 minutes. The report tool applies it.
- `silent-run`: The fallback when the report gives `no-data`: a run is stuck when its session shows no new activity for 30 minutes.
- `stale-pr`: A PR is stale after 2 hours without activity.
- `retry`: The total attempts of one operation on one item, across all runs, the first attempt included: outage 4, rate-limited 4, ambiguous-write 3, stale 3, credentials-lost 2, unrecognized 2, ownership-lost 1, permission-denied 1, invalid-transition 1. A count of 1 is no retry. setup-named: the budget of the class that the response gets when the setup line is left out.
- `pick-wait`: A free slot that found no line picks again every 2 minutes.
- `orphan-ref-wait`: 10 minutes. A claim ref with no claim marker of its state waits this long in the memory of the runner. Then the runner reads the markers again and deletes the ref when no claim marker of that state has come. A claim marker that comes first keeps the ref. Without this line the runner never deletes such a ref.
- `item-cooldown`: After a run of an item that ended as failed, that the cap bound cut, with no model work or with the stage label of the item unchanged, the runner of that machine claims the item again at most every 30 minutes. A run that a person stopped sets no cooldown. A run that ended as `handed-off` with the release reason `waiting` and moved no label gives a cooldown of 5 minutes, or the item cooldown when that is shorter, because it waits on a person, on a merge or on a check, and no failure happened. An end that the runner or its machine caused (an outage, a lost session, a gate tool fault) gives a cooldown of 5 minutes instead, and the cooldown doubles with each such end of that item in the same stage, up to 4 hours.
- `cap-drain`: The drain after a cap waits at most 60 minutes for the runs that still work. After that time the runner stops them now, as a second signal does. Each run that it cuts counts as one failed run of its item. The drain for a newer runner has the same time, and a run that it cuts counts as no failed run. A drain that a person started has no such time. A first Ctrl+C during a drain that already runs does not lift its time.
- `breaker`: An outage breaker cools down for 5 minutes, or for the time that the response names when it is longer.
- `review-rounds`: 5. When one review stage of an item holds this many verdicts that request changes, after the newest approval of that stage or its newest escalation marker, whichever is later, or the item holds this many `DISPUTE` markers after the newest escalation marker of any stage, the runner claims it no more: it adds <fact>tracker.labels:waiting-on-a-person</fact> and posts one `NEEDS-HUMAN escalation` comment.
- `provider-wait`: A run waits for its provider for at most 120 minutes. A usage limit, provider errors, a stopped provider or a harness status `error` start the wait. After it the run ends as stuck. The cause is `provider-wait` when the provider stated the limit or the error. The cause is `agent-error` when only the session shows the status `error`. A restart of the runner does not start this wait again. The item goes back to the queue, and neither cause counts against it.
- `prepare-step`: One attempt of a prepare step ends after its time: install 20 minutes, build-lint 30 minutes, sync-website 10 minutes, hooks 5 minutes. A step has at most 3 attempts.
- `merged-open-grace`: 10 minutes. When a PR is merged and its issue is still open after this time, the item gets no model turn: the runner adds <fact>tracker.labels:waiting-on-a-person</fact> and a person closes or reopens the work.

<setup>

- `ai-sdlc/repository/setup/build.md`

</setup>
