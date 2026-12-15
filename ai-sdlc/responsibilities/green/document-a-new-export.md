# Document a new export

<when>

- Your change adds a public export: a name that an entry of `PUBLIC_ENTRIES` exports, as `ai-sdlc/repository/knowledge/code/doc-blocks-and-examples.md` says (today kernel and schema). An export of another package is not public for this file: write no doc block.

</when>

<do>

- Add its doc page with a sample that runs, in the same PR. Or link an issue for the page.
- Write its one doc block: a summary sentence, its tags, and a link to the doc page.

</do>

<do-not>

- Do not put an example in the doc block.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/code/no-comments-in-code-tests-or-tools.md`
- `ai-sdlc/repository/knowledge/code/doc-blocks-and-examples.md`

</knowledge>
