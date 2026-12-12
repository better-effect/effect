# Decisions: gates and merging

- DL-314 (#2057): the local preflight before a push is the command of PR CI: the affected projects and the repository gates.
- DL-380 (#2382): never commit or push with `--no-verify` or `HUSKY=0`. Never use `git commit -n`.
- DL-255 (#1432): the merge queue is on the main branch. The code reviewer queues a merge-ready PR.
- DL-211 (#1057): every PR merges the normal way, through the queue.
- DL-183, DL-186: a person queues only the named exceptions.
