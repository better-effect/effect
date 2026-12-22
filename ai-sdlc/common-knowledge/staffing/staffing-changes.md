# Staffing changes

## What a staffing change is

- A staffing change changes the workers of the team. These are staffing changes: add, remove or replace a slot. Change the agent id, the model, the vendor, the schedule, the brief or the thread of a slot. Turn the scheduled task of a slot on or off. Start a worker session outside the list of slots.
- These are no staffing change: stop a stuck run and start the next run of the same slot, the self-wake of a run at the end of its item as `ai-sdlc/responsibilities/work/clear-your-session.md` says, enable the sweep task again as the check that the sweep runs says, disable the watch task when the goal is done, a claim, a release, a pick. The slot stays the same.

## Who makes it

- A person makes each staffing change.
- An agent makes a staffing change only with an authorization of a person, and only as the next section says. Without one, an agent makes no staffing change.

## A shortage

- A stage is short when one of these is true:
  - It has pickable work, and no eligible session can take it.
  - Fewer eligible sessions run than its target.
  - The targets call for one more session.
- A full WIP limit is no shortage.
- A shortage is an observation. It changes zero slots, starts no session and wakes no session. The scheduler of the slots adds capacity.
- Write one shortage line for each short stage in your sweep note or watch note: the stage, the pickable count, the eligible sessions that run, and your recommendation. The count of items does not change the count of lines.
- When the list of slots or sessions does not load in full (a page is missing), the count of sessions is unknown. Write `unknown` for it. Start nothing, and base no recommendation on it.

## An authorization

- An authorization is a decision of a person in its decision record: an <fact>tracker.markers:answer</fact> marker or an <fact>tracker.markers:approved-by-a-person</fact> marker. An agent never writes it, and a note of an agent is no authorization.
- It names each slot by its agent id, the change for each slot, and an end time in UTC.
- It allows only the named change on each named slot. Every other slot stays as it is, also when the same shortage touches it. Every other change to a named slot is unauthorized.
- It allows its change once.
- Read the end time before the change. When the time now is at the end time or after it, the authorization is expired. Reject it: make no change.
- An authorization with no end time, or one that names a slot by a role, a model or a count in place of an agent id, is not explicit. Reject it: make no change.
- After a rejection, ask a person with a <fact>tracker.markers:question</fact> marker. Name the authorization and why you rejected it.
- After a change, name in your note the link of the authorization, the slot, the change and the time.

## Samples

- Three reviews wait in code review, and no eligible reviewer runs. The sweep writes one shortage line: code review, 3 pickable, 0 eligible sessions. Zero sessions start.
- The list of slots does not load. The watch writes the sessions of each stage as `unknown`. Zero sessions start.
- Code review has 8 pickable items and fewer sessions than its target for three sweeps. The sweep recommends one more code review session in its note. Zero slots change.
- An authorization names the code review slot `<slot a>`, the change "set the model to `<model id>`", and the end time 18:00 UTC. At 17:40 UTC an agent changes the model of `<slot a>` only. The code review slot `<slot b>` is short too, and it stays as it is.
- The same authorization is read at 18:05 UTC. It is expired. The agent rejects it, changes no slot, and asks a person.

<setup>

- `ai-sdlc/setup/sessions.md`

</setup>
