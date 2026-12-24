# Runs and slots

## Slot and run

- A slot is one worker of the team on one machine. Its agent id is `<login>/<machine>/<slot>`. A slot lives as long as the runner of its machine runs.
- A run is one item of one slot. It starts when the runner makes its run id, and it ends at its outcome. Two runs of one slot are two runs, also when they share the agent id and the session.
- The runner makes the run id: `<agent id>@<UTC start time as YYYYMMDDTHHMMSSZ>`, for example `<agent id>@20260101T090000Z`. A session never makes a run id.
- The run id goes into each `claim`, `released` and `trace` marker of the run, as the field `run=`.
- The claim belongs to the run, not to the slot. A run holds a claim only when the newest `claim` or `released` marker of the item is a `claim` marker with its run id. A stray `released` marker is skipped: `ai-sdlc/common-knowledge/claiming/claim-holder-and-claim-refs.md` defines it.
- A receipt is a `released` or a `trace` marker with a run id. It proves a step of that run only. A receipt of another run, also an earlier run of the same slot, does not finish a run.

## One item for each run

- A run works one item. When the item reaches its outcome, the run ends. The next run of the slot takes the next item, after the harness of the order ended.
- A rejected candidate is no item. It does not use up a run: the runner takes the next line of the pick list. A rejected candidate is a pick line that a check before the claim skips, a refused claim create, and a claim that the stage check after the create gives back.

## A later run of the same item

- A run can end before its last effect: a lost claim, a stop, a failed write. The item then holds a part of the hand-off. A later run of the same item, of any slot, goes on from that part.
- What the earlier run wrote is on the item: the issue body, the comments and the commits of the work branch. Start from that state, not from an empty plan or an empty branch.
- Keep a text that is on the item. A plan in the body stays the plan. An answer comment that stands after the newest verdict stays the answer. Post no second copy of a comment.
- Keep a report of an earlier run only when it names the commit that it ran on, and that commit is the commit that you work on. For a test proof that commit is the head of the work branch. For a measurement of a plan it is the commit of `origin/main` that your inputs name. For each other report, ask for a new run.
- The run folder of an earlier run of this machine can stand next to your run folder. You may read a body file or a report in it. It is a source like the issue: check it as this section says before you use it.
- Check again each fact that can be old. Read the checks in the inputs of your own order, not the checks of the earlier run. Read each line anchor of a plan on the newest main. Read each finding of the newest verdict and find its answer.
- Add only the effects that are missing, in the order of the hand-off file. Add an effect that edits a body only when you change that body.
- The round of your marker is the round of the hand-off that did not finish. Count it from the markers that are on the item, as for each other round: the earlier run posted no marker for it.
- Your result holds your own effects and your own run id. A receipt of the earlier run finishes no step of your run.
- Name in the summary of the result each part that you kept from the earlier run.

<setup>

- `ai-sdlc/setup/vcs.md`
- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/repository/setup/telemetry.md`

</setup>
