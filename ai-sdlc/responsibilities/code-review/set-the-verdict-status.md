# Set the verdict status

<when>

- You posted a code verdict.

</when>

<do>

- Approved, and no thread, comment or formal review stands open: add the effect `verdict-status` with the state `success`.
- Approved, and one of those stands open: add the effect `verdict-status` with the state `pending`. Count the first consolidated set of unanswered actionable minor comments here. Once MINOR PASS is recorded, later advisory notes do not count as open comments.
- Changes requested: add the effect `verdict-status` with the state `failure`.
- Each effect comes after the `comment` of the verdict, and it has the description. A new status replaces any earlier status on that commit.
- After a success: add the effect `rerun-verdict` at once, as the next effect, to re-run the CI jobs of that commit. The runner refuses a success status with no `rerun-verdict` after it. A status starts no CI run, so the `Verdict` job stays red, and the PR cannot enter the merge queue, until it runs again.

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
