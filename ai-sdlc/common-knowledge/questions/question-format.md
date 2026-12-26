# The format of a question to a person

- Title: `## Q<n>: <title> (#issue, PR, priority)`.
- The id `Q<n>`. In a worker run: `n` is the field `next` of `inputs/next-question.json`. When that file holds an `error`, write a `needs-input` result with the request `issue` for the issue of the run: it reads the number again. When the file still holds an `error` after that, post the question with the first line `QUESTION` and no number, and quote the error in one line. The question desk gives the number. In a single-job session: `n` is one more than the number that <action>tracker:newest-question-id</action> prints. Many lines of the queue have no number; the action reads them all. In each other case never leave the number out. Never use letters. See `ai-sdlc/common-knowledge/places/decision-log.md` and `ai-sdlc/repository/knowledge/sources.md`.
- "In plain words": what is blocked and why, as short bullets. Define every term. Say what it blocks.
- The comparison lines of this repository: `ai-sdlc/repository/knowledge/questions.md`.
- "Options, ranked for AI": 2 to 5 options, best first. Each option line starts with its letter, for example `- A: <the option>`. The runner can turn the question into a decision issue, and the letter is then the id that a model picks. Each has its own code sample, or a text sample for a process question. Each has one `AI:` line that says how well an agent understands and uses it.
- "Recommendation": with the reason, and what changes after the answer.
- When you cannot write two options, no choice is open. Then a person must act: write `Never: person-acts`, and say who must do what.
- The last line gives the reply format: `Q<n> A`.
- A question to a person holds the line `Never: <id>`. The id is a line of `ai-sdlc/common-knowledge/decisions/what-models-never-decide.md`.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
