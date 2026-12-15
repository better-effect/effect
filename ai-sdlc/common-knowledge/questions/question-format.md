# The format of a question to a person

- Title: `## Q<n>: <title> (#issue, PR, priority)`.
- The id `Q<n>`: one more than the number that <action>tracker:newest-question-id</action> prints. Many lines of the queue have no number; the action reads them all. Never leave the number out, and never use letters. Run the action right before you post the question, not earlier in the run: another run can take the number in the time between. See `ai-sdlc/common-knowledge/places/decision-log.md` and `ai-sdlc/repository/knowledge/sources.md`.
- "In plain words": what is blocked and why, as short bullets. Define every term. Say what it blocks.
- The comparison lines of this repository: `ai-sdlc/repository/knowledge/questions.md`.
- "Options, ranked for AI": 2 to 5 options, best first. Each has its own code sample, or a text sample for a process question. Each has one `AI:` line that says how well an agent understands and uses it.
- "Recommendation": with the reason, and what changes after the answer.
- The last line gives the reply format: `Q<n> A`.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
