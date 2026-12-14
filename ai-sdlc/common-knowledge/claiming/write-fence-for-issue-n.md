# Write fence for a work branch

- A push is never forced. So a push lands only on top of the head that the agent built on.
- The <fact>tracker.markers:claim</fact> marker carries the last pushed commit of its holder.
- An agent that takes the item over starts from that commit.
- When a push is refused as not a fast-forward: stop and push nothing.
- When the branch holds a commit that you did not make: stop and push nothing. One exception: the new commits only merge main, for example a merge of main by another session or by the tracker. <action>vcs:foreign-commits-not-main</action> prints nothing for them. Merge the remote branch into yours, run your checks again, and push a fast-forward. When your tree after that merge is the same as the remote head, push nothing and use the remote head as your head. RED runs on #358 and #3119, and GREEN runs on #678 and #3058, met such a merge during a live claim and had to guess (14 Dec).

<setup>

- `ai-sdlc/setup/vcs.md`

</setup>
