# Set the verdict status

<when>

- You posted a code verdict.

</when>

<do>

- Approved, and no thread, comment or formal review stands open: set the status to success.
- Approved, and one of those stands open: set the status to pending.
- Changes requested: set the status to failure.
- Replace any earlier status on that commit.
- After a success: re-run the CI jobs of that commit with <action>tracker:rerun-verdict</action>. A status starts no CI run, so the `Verdict` job stays red, and the PR cannot enter the merge queue, until it runs again.

</do>

<do-not>

- Do not read the status to decide whether a thread stands open. Count the threads.

</do-not>

<then>

- Success: `ai-sdlc/responsibilities/code-review/approve-code.md`.
- Pending: `ai-sdlc/responsibilities/code-review/return-a-pr-with-open-threads.md`.
- Otherwise: `ai-sdlc/routes/after-a-verdict.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/verdict-status.md`
- `ai-sdlc/common-knowledge/review/merge-ready.md`

</knowledge>
