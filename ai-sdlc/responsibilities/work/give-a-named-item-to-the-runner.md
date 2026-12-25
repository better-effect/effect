# Give a named item to the runner

<when>

- The prompt of a person names an issue or a PR, and asks for work on it.

</when>

<do>

- Tell the person to start the runner with the item as its first order: <action>runner:start-with-items</action>. The runner claims the item and gives it to a worker of the machine.
- When the runner runs already, tell the person to stop it and start it again with the item.

</do>

<do-not>

- Do not work the item by hand. Do not claim it, and do not post a marker on it.

</do-not>

<then>

- The person asked for work on the item: end.
- The person asked only a question about the item: `ai-sdlc/tasks/research-a-question.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/team-tools/brief.md`

</knowledge>
