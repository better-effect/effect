# Document a new export

<when>

- Your change adds a name that `publicExportsOf(root)` lists under its declaring file, as `ai-sdlc/repository/knowledge/code.md` explains. The list comes from the `exports` maps in `packages/*/package.json`. The generator considers every package and excludes none by name. Packages with `bin` contribute no public declarations.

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

- `ai-sdlc/repository/knowledge/code.md`

</knowledge>
