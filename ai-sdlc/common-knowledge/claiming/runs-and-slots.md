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

<setup>

- `ai-sdlc/setup/vcs.md`
- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/repository/setup/telemetry.md`

</setup>
