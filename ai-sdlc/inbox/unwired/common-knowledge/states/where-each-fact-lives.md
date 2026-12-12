# Where each fact lives

- **the issue depends on another issue:** the `Depends on` line of the issue body
- **who works on the issue now, and until when:** the claim (a Git ref) and the newest claim comment with its lease
- **which model wrote the plan, tests or code:** the handoff comment of that stage
- **the review verdict, its round and its findings:** the verdict comment
- **the tests are frozen, and at which commit:** a line in the PR body that the test reviewer writes
- **the code is approved at a commit:** the review status check on that commit
- **why a person must act:** the newest person question, escalation or ready-for-person-merge comment
- **the implementer disputes a test:** the newest dispute comment
- **a person accepts a failed check:** an person comment that names the check and the commit
- **a person builds the issue:** the delivery line of the issue body
- **why the queue ejected a PR:** the queue's removal event and its reason

The runbooks give the exact comment markers. The [glossary](agent-guide/glossary.md) defines the terms.
