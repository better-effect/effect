# Claim holder and claim refs

## The holder of an issue

- A claim is live while the end of its lease is in the future and no matching released marker ended it.
- A released marker matches a claim marker when its `run=` field is the run id of that claim marker. A claim marker with no `run=` field comes from before run ids: a released marker with no `run=` field, or with `run=none`, and the same `worker=` field matches it.
- A released marker is stray when it does not match the newest claim marker before it. A stray marker ends no claim.
- In each read of "the newest claim or released marker", skip each stray released marker and read the marker before it.
- When two markers have the same second, the comment with the lower id is the older.
- The holder of an issue is the newest claim marker, when no matching released marker comes after it and its lease is in the future. Otherwise the issue has no holder.
- An issue has one lease in all states together: at most one holder, in the state of the stage label or in any other. A live claim of one state blocks every other run in every state.
- The runner reads and writes these markers. The steps of a claim, a takeover and a release are in `ze-factory/docs/runner/claims.md`.

## Claim refs that go and claim refs that stay

- Sort a claim ref by a fresh read of the claim markers of its issue. Look at the claim markers of the state of the ref.
- Owned: the newest claim marker of that state is the holder. The ref serves it. Only the run of that claim deletes it, at its release.
- Expired: the issue has no holder, and the newest claim marker of that state has a lease in the past and no matching released marker. Only a takeover of the expired claim deletes the ref: the runner first posts the released marker `lease-expired`, then deletes the ref, then creates its own.
- Released: the newest claim marker of that state has a matching released marker after it. The ref goes like an expired ref: the runner reads the claim markers, waits one minute, and reads them again. When no newer claim marker of that state came, it deletes the ref, creates its own, and checks after the create.
- Ambiguous: any other ref. That is a ref of a state with no claim marker at all.
- A ref of a state with no claim marker at all can be the create of a run that waits for its marker. It can also be an orphan of a run that ended between its create and its marker. Every claim ref points at a commit of main, and the tracker does not show when a ref was made. So no read tells the two apart.
- An ambiguous ref is quarantined. No run deletes it, also not on a pick line that ends with `(free claim ref: delete it, then claim)`. The runner takes the next line of the pick list.
- A late claim marker of that state makes the ref owned. Its live claim reserves the issue.
- A ref `claim/job-<job>` is the lease ref of a single-job slot, not a claim of an item. It names no state and no issue: the heal pass and the sort of refs skip it. The lease comment on the sweep log holds the job.
- An orphan stays. No create of its state succeeds while it stands. The heal pass lists it as a sign. Only a person deletes a quarantined ref, after a read of the claim markers shows that no claim came.

<setup>

- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
