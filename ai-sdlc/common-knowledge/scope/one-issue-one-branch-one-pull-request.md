# One issue, one branch, one pull request

- One issue is one concern and is closed by one PR. The one exception is a verify-only issue or an issue that another merged PR delivered. It closes without a PR on a confirmed `VERIFIED` comment ("verify without a change", "confirm a verification"). Size counts added lines only: aim for at most 1000 added lines; the hard limit is 2000 added lines (generated code excluded: the paths `.gitattributes` marks `linguist-generated=true`, read with <action>vcs:read-attribute</action>; a pattern goes there only when a repo generator writes those files and a gate keeps them fresh, ). Deleted lines are free. Lines of `.spec.ts` files are not counted. A PR, or a part of one, that is only formatter re-indentation is sized with <action>vcs:diff-without-whitespace</action>, like generated code; the formatter step is its own commit with the trailer `Formatter-only: true`, and CI verifies it (#1130, ). A commit that only renames names is not counted either: it carries one `Rename-only: <old> -> <new>` trailer per name, and the `pr-size` gate counts it only when its diff holds nothing but those names.

<setup>

- `ai-sdlc/setup/vcs.md`

</setup>
