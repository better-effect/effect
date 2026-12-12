# Schema: a decision file

- A decision file holds the decisions of one topic. It is a file in `ai-sdlc/decisions/`.
- Each line is one decision: its id, the issue of its record when there is one, then the rule in one or two sentences.
- A decision id is written only in a decision file. No other file carries one.
- A new decision goes into the file of its topic, at the end.
- A new topic gets a new file and a new line in `ai-sdlc/decisions/index.md`.
- `ai-sdlc/decisions/index.md` is a switch on the topic of a question. Its last line is the default.
- A decision file names no task, no route and no responsibility.
