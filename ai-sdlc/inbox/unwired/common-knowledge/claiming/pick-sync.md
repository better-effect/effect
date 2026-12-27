# Pick and claim: sync the spec mirror

Claim `claim/sync-0`. Only one sync runs at a time. A returned sync PR comes first. In its existing branch, run `git merge origin/main` (never rebase or force push). Regenerate the docs if Drive changed. Answer each review finding (fix it and reply with the commit sha, then resolve the thread) and each unanswered PR comment. Run the preflight. Push. Put `stage:code-review` back on the issue.
