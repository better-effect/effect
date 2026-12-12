# In the merge queue

CI runs the full `STUBS=error pnpm check` (the workflow sets error mode with #1731) and fails a PR that has no successful `review/verdict` on its head (step `Code verdict on every queued pull request`, #1972). A PR merges only from the queue.
