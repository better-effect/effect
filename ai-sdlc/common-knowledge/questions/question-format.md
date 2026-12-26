# The format of a question to a person

- Title: `## Q<n>: <title> (#issue, PR, priority)`.
- The id: in a worker run, write `Q<n>` as it stands. The runner puts in the number when it posts. When `inputs/next-question.json` holds a number, write that number. Never ask for a new read. In a single-job session: `n` is one more than the number that <action>tracker:newest-question-id</action> prints. Never use letters. See `ai-sdlc/common-knowledge/places/decision-log.md` and `ai-sdlc/repository/knowledge/sources.md`.
- "In plain words": what is blocked and why, as short bullets. Define every term. Say what it blocks.
- The comparison lines of this repository: `ai-sdlc/repository/knowledge/questions.md`.
- "Options": 2 to 5 options. A question with a `Never:` line goes to a person: rank its options for AI, best first. Any other question goes to models: write its options in neutral words and with no rank. Each option line starts with its letter, for example `- A: <the option>`. The runner can turn the question into a decision issue, and the letter is then the id that a model picks. Each has its own code sample, or a text sample for a process question. Each has one `AI:` line that says how well an agent understands and uses it. The runner refuses a question for models with fewer than 2 option lines.
- "Recommendation": the option that you prefer, with the reason, and what changes after the answer. For models it is one input to the pick.
- The line `Searched: <paths>` names the decision log, the process files and the specs that you searched for an answer. When one of them holds the answer, ask no question: `ai-sdlc/common-knowledge/questions/settle-before-you-ask.md`.
- When you cannot write two options, no choice is open. Then a person must act: write `Never: person-acts`, and say who must do what.
- The last line gives the reply format: `Q<n> A`.
- A question to a person holds the line `Never: <id>`. The id is a line of `ai-sdlc/common-knowledge/decisions/what-models-never-decide.md`.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
