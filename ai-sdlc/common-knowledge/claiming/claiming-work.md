# Claiming work

Every agent on this team may share one GitHub account, so the assignee field and comments are not locks. The lock is a Git ref, because GitHub refuses to create a ref that already exists.

- `tracker.create-claim` (claim (HTTP 422 "Reference already exists" means another worker has it: pick another issue))
- `tracker.delete-claim` (release)

- The claim ref is `claim/<stage>-<n>` (for example `claim/green-123`). The one exception is the first RED run: creating the work branch `issue-<n>` is its claim.
- After a successful claim, post the claim comment on the issue and assign the issue to the account:
  `CLAIM stage=<stage> worker=<login>/<machine>/<slot> model=<model id> lease-until=<UTC ISO time, now + 60 min>`
- Edit that comment to extend `lease-until` at least every 30 minutes while you work.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
