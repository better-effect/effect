# Staffing changes

## What a staffing change is

- A staffing change changes the workers of the team. These are staffing changes: add, remove or replace a slot. Change the agent id, the harness, the model or the vendor of a slot. Start or stop a runner. Start a worker session outside the slots of a runner. A person makes each of them by a new choice in the runner of the machine.
- These are no staffing change: the runner stops a stuck run of its own slot and starts the next run of the same slot, the new harness of each order, a takeover of the lease of a job, a claim, a release, a pick. The slot stays the same.

## Who makes it

- A person makes each staffing change, by a choice in the runner of the machine. No agent makes one.

## A shortage

- A stage is short when one of these is true:
  - It has pickable work, and no eligible session can take it.
  - Fewer eligible sessions run than its target.
  - The targets call for one more session.
- A stage that holds many issues is no shortage by itself.
- A shortage is an observation. It changes zero slots, starts no session and wakes no session. A person adds capacity with the runner of a machine.
- Write one shortage line for each short stage in your sweep note or watch note: the stage, the pickable count, the eligible sessions that run, and your recommendation. The count of items does not change the count of lines.
- When the list of slots or sessions does not load in full (a page is missing), the count of sessions is unknown. Write `unknown` for it. Start nothing, and base no recommendation on it.

## Samples

- Three reviews wait in code review, and no eligible reviewer runs. The sweep writes one shortage line: code review, 3 pickable, 0 eligible sessions. Zero sessions start.
- The list of slots does not load. The watch writes the sessions of each stage as `unknown`. Zero sessions start.
- Code review has 8 pickable items and fewer sessions than its target for three sweeps. The sweep recommends one more code review session in its note. Zero slots change.

<setup>

- `ai-sdlc/setup/sessions.md`

</setup>
