# Find competing names

<when>

- A naming pass runs, and you hold its lock.

</when>

<do>

- Read the checkpoint of the last pass.
- Find the next revision that added or changed a public declaration.
- Judge the listed declarations in context, by the naming rules.
- Put the declarations that compete into one group: two names for one meaning, or one name with two meanings.
- When each group of the revision has its issue: move the checkpoint.

</do>

<do-not>

- Do not change code or vocabulary.
- Do not open a PR.
- Do not move the checkpoint when a write failed or the question limit is reached.

</do-not>

<then>

- A group without an issue: `ai-sdlc/responsibilities/any-stage/file-a-naming-question.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/naming/naming-pass-commands.md`
- `ai-sdlc/common-knowledge/code/naming-rule.md`
- `ai-sdlc/common-knowledge/limits.md`

</knowledge>
