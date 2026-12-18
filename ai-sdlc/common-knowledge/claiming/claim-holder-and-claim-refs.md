# Claim holder and claim refs

- The runner does what this file says. In this file, "you" is the runner of one slot. A worker session does none of it.
  These rules use only the claim ref `claim/<state>-<n>` and the `claim` and `released` markers. No other store holds a claim.

## The key and the id of a claim

- The key of a claim is the repository and the issue number. The repository is `R` of the tracker setup.
- A ref, a marker, a label or a comment in another repository never claims an issue of `R`, also when the number is the same. The upstream repository has an issue 42 too. A claim on that issue does not reserve issue 42 of `R`, and a claim on issue 42 of `R` does not reserve it.
- The id of a claim is the run id in the `run=` field of its claim marker.
- The ref name names a state and an issue, not a claim. Two claims of one state, one after the other, use the same ref name. So a ref never proves which claim it serves.

## The holder of an issue

- Read every claim and released marker of the issue with <action>tracker:list-claim-markers</action>. It prints them oldest first.
- A released marker matches a claim when its `run=` field is the run id of that claim. A claim marker with no `run=` field comes from before run ids: a released marker with no `run=` field, or with `run=none`, and the same `worker=` field matches it.
- A released marker is stray when it does not match the newest claim marker before it. A stray ends no claim.
- In every read of "the newest claim or released marker", skip each stray released marker. Read the marker before it.
- Two markers of the same second: the comment with the lower id is the older.
- The holder of the issue is the newest claim marker, when no matching released marker comes after it and its lease is in the future. Otherwise the issue has no holder.
- <action>tracker:read-newest-claim-marker</action> prints only the newest line. When that line starts with `CLAIM `, it is the newest claim marker. When it starts with `RELEASED `, run <action>tracker:list-claim-markers</action> and check that it matches the newest claim marker before it.

## Release only your own claim

- A release names the claim that it ends. Its `run=` field is the run id of that claim. A takeover posts the released marker with the reason `lease-expired` and the run id of the old claim.
- Before the first write of a release, read the claim markers. The delete of the ref and the released marker are the two writes. Then take the first case that holds:
  1. A released marker with your run id matches your claim: your release is done. Write nothing. A retry after a lost response gives no second released marker.
  2. The newest claim marker is your claim: delete your ref, then post the released marker with your run id. This holds also when your lease ended and no other run took the claim.
  3. The newest claim marker is the claim of another run: your claim ended. Delete no ref and post no marker. The ref has the same name and serves that claim. The outcome is `ownership-lost`.
- A run can take your claim over between your read and your delete, when your lease ended. Then your delete removes its ref, and your released marker is stray: it ends nothing.
- At each beat, the holder reads its claim ref with <action>vcs:list-remote-claims</action>. When the holder is your claim and your ref is gone, create the ref again. When that create is refused, read the claim markers again and follow the holder.
- Sample: run A holds `claim/red-<n>`, and its lease ends. Run B posts the released marker `lease-expired` with A's run id, deletes the ref, creates it again and posts its claim. A replays its release. Its read shows B's claim as the newest claim marker: case 3, A writes nothing. B stays the holder.
- Sample: in the same race, A's delete and A's released marker land after B's claim. The released marker names A's run, and the newest claim marker before it is B's claim: it is stray. B skips it at its next beat and stays the holder. B finds its ref gone and creates it again.
- Sample: A releases, and the response of the post is lost. A retries the release and reads the markers. A released marker with A's run id matches A's claim: case 1. The history holds one released marker.

## One lease for each issue

- An issue has at most one holder, in all states together. A live claim of any state blocks a claim of each other state of the issue, for every other run.
- Before the create of your claim, read the holder. When it is a claim of another run, in any state, take the next line of the pick list.
- After a delete of a ref of another run: when a claim marker of that state is newer than your read before the delete, leave the ref. It serves that claim. Take the next line.
- After your create succeeds and before you post your marker, read the stage label and the claim markers again. When the label is not the state of your claim, or the holder is a claim of another run in any state, delete your ref, post no marker, and take the next line. Your create made that ref, so it goes.
- A ref of another state with no live claim marker behind it does not block your claim. When its state has no claim marker at all, it is a ref that waits for its marker, or a quarantined ref. The check after its own create gives a waiting ref back, because only one state is the state of the label.
- When two live claims of two states stand on one issue all the same, the newest claim marker holds. The other run follows the rules of claiming work for a claim of another state.
- Sample. A green worker gets a green line for issue 42 from an old pick. Its read before the create shows the RED claim: it takes the next line. When it created `claim/green-<n>` before that read, the read after the create shows the RED claim. It deletes `claim/green-<n>` and posts no marker. The RED run stays the holder.
- Sample: issue 42 of the upstream repository has a claim ref of its own. The green worker reads only `R`. That claim does not block issue 42 of `R`.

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
- The refs that go, and the run that deletes each one:
  - Your own ref, at your release, in case 2 of the release.
  - Your own ref right after your create, when the check after the create gives the claim back.
  - Your own ref when your claim ended and the holder is a claim of another state.
  - An expired ref, in a takeover.
  - A released ref, after the wait and the second read.
  - A quarantined ref, by a person.
- Each other ref stays.
- Sample: the ref `claim/red-<n>` appears, and the issue holds no red claim marker. Run W has a pick line that ends with `(free claim ref: delete it, then claim)`. W sorts the ref as ambiguous. It deletes nothing and takes the next line. One minute later the creator posts its claim marker. The ref is owned now, and the next pick skips the issue as claimed. When no marker comes, the ref stays and the heal pass lists it.

<setup>

- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
