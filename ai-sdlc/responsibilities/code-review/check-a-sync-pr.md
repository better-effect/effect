# Check a sync PR

<when>

- The PR is a sync PR.

</when>

<do>

- Check that it changes only the spec mirror and, when the decision index exists, what the index needs for the new decision ids of this sync.
- Check that each changed doc of the spec mirror matches its export from Drive.
- When the decision index exists, also when the PR changes no index page: take the expected ids from the new decision rows and spec ids of the sources. Compare them both ways with the new source links of the index.
- For each new source link, check its target, its module and its feature, and that the link of a pending decision issue stays beside the new row.
- Flag each missing, extra, duplicate, misplaced or unrelated index edit. A duplicate is the same link twice under one feature. The same id under a second feature that it applies to is correct.
- Check that the PR lists the changed headings.

</do>

<do-not>

- Do not look for a plan. A sync PR has none.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/code-review/write-findings-on-the-pr.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/sync-pr.md`
- `ai-sdlc/repository/knowledge/sources.md`

</knowledge>
