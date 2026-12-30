# Claim holder and claim refs

## The holder of an issue

- A claim is live until the earlier of its `lease-until` and the last edit of its comment plus two leases, and no matching released marker ended it.
- Only a marker of a trusted author counts: its author has the association `OWNER`, `MEMBER` or `COLLABORATOR`, or its login is in the config key `trustedLogins`.
- A released marker matches a claim marker when its `run=` field is the run id of that claim marker. A claim marker with no `run=` field comes from before run ids: a released marker with no `run=` field, or with `run=none`, and the same `worker=` field matches it.
- A released marker is stray when it does not match the newest claim marker before it. A stray marker ends no claim.
- In each read of "the newest claim or released marker", skip each stray released marker and read the marker before it.
- When two markers have the same second, the comment with the lower id is the older.
- The holder of an issue is the newest claim marker, when no matching released marker comes after it and its lease is in the future. Otherwise the issue has no holder.
- An issue has one lease in all states together: at most one holder, in the state of the stage label or in any other. A live claim of one state blocks every other run in every state.
- The runner reads and writes these markers. The steps of a claim, a takeover and a release are in `ze-factory/docs/runner/claims.md`.

## A claim ref that stays

- A claim ref with no claim marker of its state at all is quarantined. It can be the create of a run that waits for its marker. It can also be an orphan of a run that ended between its create and its marker. No read tells the two apart.
- No create of its state succeeds while a quarantined ref stands. The heal pass lists it as a sign. The runner deletes it after the time of <fact>limits:orphan-ref-wait</fact>, when a second read of the claim markers shows that no claim came. Without that limit, only a person deletes it.
- A ref `claim/job-<job>` is the lease ref of a single-job slot, not a claim of an item. It names no state and no issue: the heal pass skips it, and so does the sort of refs. The lease comment on the sweep log holds the job.
- The runner sorts each other claim ref, and it deletes the ref of an expired or a released claim: `ze-factory/docs/runner/claims.md`.

<setup>

- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
