# Claim holder and claim refs

## Claim refs that go and claim refs that stay

- Sort a claim ref by a fresh read of the claim markers of its issue. Look at the claim markers of the state of the ref.
- Owned: the newest claim marker of that state is the holder. The ref serves it. Only the run of that claim deletes it, at its release.
- Expired: the issue has no holder, and the newest claim marker of that state has a lease in the past and no matching released marker. The ref goes only in a takeover of the expired claim: first the released marker `lease-expired`, then the delete, then your own create.
- Released: the newest claim marker of that state has a matching released marker after it. The ref goes like an expired ref: read the claim markers, wait one minute, and read them again. When no newer claim marker of that state came, delete the ref, create your own, and do the check after the create.
- Ambiguous: any other ref. That is a ref of a state with no claim marker at all.
- A ref of a state with no claim marker at all can be the create of a run that waits for its marker. It can also be an orphan of a run that ended between its create and its marker. Every claim ref points at a commit of main, and the tracker does not show when a ref was made. So no read tells the two apart.
- An ambiguous ref is quarantined. No run deletes it, also not on a pick line that ends with `(free claim ref: delete it, then claim)`. Take the next line of the pick list.
- A late claim marker of that state makes the ref owned. Its live claim reserves the issue.
- A ref `claim/job-<job>` is the lease ref of a single-job slot, not a claim of an item. It names no state and no issue: the heal pass and the sort of refs skip it. The lease comment on the sweep log holds the job.
- An orphan stays. No create of its state succeeds while it stands. The heal pass lists it as a sign. Only a person deletes a quarantined ref, after a read of the claim markers shows that no claim came.

<setup>

- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
