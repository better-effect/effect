# Claiming work

Every agent on this team may share one GitHub account, so the assignee field and comments are not locks. The lock is a Git ref, because GitHub refuses to create a ref that already exists.

```sh
# claim (HTTP 422 "Reference already exists" means another worker has it: pick another issue)
gh api repos/better-effect/effect/git/refs -f ref=refs/heads/<claim-ref> -f sha="$(git rev-parse origin/main)"
# release
gh api -X DELETE repos/better-effect/effect/git/refs/heads/<claim-ref>
```

- The claim ref is `claim/<stage>-<n>` (for example `claim/green-123`). The one exception is the first RED run: creating the work branch `issue-<n>` is its claim.
- After a successful claim, post the claim comment on the issue and assign the issue to the account:
  `CLAIM stage=<stage> worker=<login>/<machine>/<slot> model=<model id> lease-until=<UTC ISO time, now + 60 min>`
- Edit that comment to extend `lease-until` at least every 30 minutes while you work.
