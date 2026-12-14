# Claiming work

- All agents can share one account of the tracker. So an assignee and a comment are not locks.
- Your agent id is the id that your brief names, as it is written there. Use it in each marker. Do not add a prefix and do not take one from your memory notes.
- The lock is the claim. <action>tracker:create-claim</action> refuses a claim that exists. Then another agent has the item: pick another one.
- A refused claim with no live claim marker behind it: another agent is between its ref and its marker, or the ref is an orphan. You cannot tell which. Take the next line of the pick list. Do not delete that ref.
- Read your claim ref back after you post your claim marker. When the ref is gone and your marker is still the newest claim or released marker, create the ref again. When that create is refused, another agent claimed after you: read the markers again and follow the newest one.
- The name of a claim is `claim/<state>-<n>`. Every state uses this name, also the first run of the tests.
- After a successful claim: post the <fact>tracker.markers:claim</fact> marker with <action>tracker:post-comment</action>, and assign the issue with <action>tracker:assign-issue</action>.
- Post the claim marker only after the create of the claim succeeded. When you posted a claim marker and the create was refused, delete your marker with <action>tracker:delete-comment</action>. Do not edit it and post no <fact>tracker.markers:released</fact> marker: a released marker ends the claim of the agent that holds the ref. Then take the next line of the pick list.
- The lease: <fact>limits:lease</fact>
- A beat edits the one "claim" comment with <action>tracker:edit-comment</action>. It sets the new end of the lease, the step that you are in and your last pushed commit. The step is the name of the responsibility file that you work in, without `.md`, as the <fact>tracker.markers:claim</fact> marker says. A new claim names the first step that its route sends you to. A beat posts no new comment. A new claim always posts its own new comment: never edit the claim comment of another agent or of a claim that ended.
- Beat after each step of your work, and as <fact>limits:beat</fact> says.
- Run a long process in the background and beat while it runs. Examples: the preflight, the full check, the tests of a project.
- A claim is live while the end of its lease is in the future, and no newer <fact>tracker.markers:released</fact> marker ended it.
- A live claim marker still reserves the issue if its claim ref is missing. Do not claim it until its lease expires or a newer released marker ends it.
- When several claim markers are live, the newest claim or released marker decides who holds the issue; an older lease does not override a newer marker.
- The newest marker is the one posted last (`created_at`). A beat edits an older claim comment and changes only its `updated_at`: it does not make that marker newer. When the earlier holder beats after your takeover claim, your claim still holds. That run ends at its next read of the newest marker.
- A <fact>tracker.markers:released</fact> marker that is newer than the <fact>tracker.markers:claim</fact> marker ends that claim, also when its lease is in the future. Its claim ref can stay behind. Such a ref is free: delete it, then create your own claim.
- A claim with a lease in the past is free for any agent. There is no waiting time.
- A live claim with your own agent id is from an earlier run of your slot. Continue that item at the step that the claim marker names. Beat, and keep the claim. When a process of yours still runs in its worktree, another run of you is alive: end this run. To tell a process of this run from an older one, read its start time with <action>vcs:read-process-start</action>. It prints UTC. A plain process list prints the local time of the machine (#677, 14 Dec). When the worktree holds commits that the earlier run did not push, they are part of the step: check them (no conflict markers, no uncommitted change), then go on from them and push them. Do not make them again.
- To take over such a claim: read the newest <fact>tracker.markers:claim</fact> marker again. When its lease is still in the past, post the <fact>tracker.markers:released</fact> marker with the reason `lease-expired`, delete the claim with <action>tracker:delete-claim</action>, and create your own claim. When the claim ref is already gone, still post the released marker, then create your claim. Two agents can take over the same claim within seconds. When your create is refused, or a claim marker of another agent is newer than your released marker, the other agent took over first: take the next line of the pick list, and delete no ref.
- After a takeover, start from the route of the state, by the newest marker that is not a claim, released or trace marker. The step in the old claim marker is the step of the other worker: do not start there. Make your own worktree with the suffix `-2` when the old one exists: a process of the old run can still work in it, and its uncommitted edits are not yours.
- Before each beat and before each push, read the newest "claim" or <fact>tracker.markers:released</fact> marker of the item. When it is not your own claim, your claim ended: stop and push nothing.
- When that newest marker is a claim of another agent for another state, delete your own claim ref. For the same state, the ref has the same name (`claim/<state>-<n>`) and can be the ref of the other agent: do not delete it. That agent reads its ref back and creates it again. In both cases post no <fact>tracker.markers:released</fact> marker. A released marker newer than that claim would end it.
- If your claim ends while you have local unpushed commits, keep the branch, push nothing, and remove only your worktree.
- To release: delete the claim, and post the <fact>tracker.markers:released</fact> marker with the reason `handoff`, `waiting`, `blocked` or `stopped`. `handoff` follows a ready marker, a verdict or a `DISPUTE` marker: another worker has the next step. `waiting` is for an answer of a person or a merge, with no such marker. `blocked` is for a cause outside the item that stops its next step, such as an open issue or a tool that does not run. `stopped` is for a claim that you end with the next step still free for another worker, such as a line that you may not work (`what-you-may-work.md`), found only after the claim.

<setup>

- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
