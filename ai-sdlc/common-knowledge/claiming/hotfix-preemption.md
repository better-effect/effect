# Hotfix preemption

- An emergency is an issue with the effective priority <fact>tracker.labels:priority-hotfix</fact>.
- An emergency does not stop a step that is in progress. No run stops, pauses or releases its item to take an emergency. No other role stops a run to make room for one.
- A push that is in progress when the emergency arrives finishes. Then the run verifies it: it runs <action>vcs:read-remote-head</action> and checks that the remote head is the commit that it pushed. Only then does the run go on.
- A worker holds at most one item. The run finishes its item to its outcome, as `ai-sdlc/common-knowledge/claiming/runs-and-slots.md` says. It does not claim the emergency beside its item.
- The next safe selection is the first pick of the slot at which the slot holds no claim. A slot that ended its run as `paused` still holds its claim. Its next run continues that claim to its outcome first.
- At the next safe selection, the emergency is the first line among the issues with no open PR: its effective priority is the highest, and it is never held. A line with an open PR still comes before it, as the file "Pick order" of this folder says.
- The first worker whose states include the stage of the emergency claims it there. Every other worker then finds a live claim and takes its next line.
- A worker whose states do not include that stage does not take the emergency.

<setup>

- `ai-sdlc/setup/vcs.md`

</setup>
