# The decision log

- The decision log belongs to the architecture documents, not to the process documents.
- Its copy in the repository is `docs/architecture/arc42/D1.md`. Search it for the topic or the id. Do not read it whole.
- The copy is a mirror. Never edit it in a PR. A newer decision can be in the master only.
- The decision log is in parts. New entries go into the newest part. The index names it.
- A part is a table. Insert a row, then fill its cells from the last cell back.
- Start a new part when the newest part passes 30 kB of text.
- After a new entry: update both range markers in the part, and the range in the Drive index.
- A decision that two models agreed on, and that no person approved yet, is not in the log. It is an issue: `ai-sdlc/common-knowledge/decisions/model-decisions.md`. Search both places.
- A cited `DL-<n>` that is not in the copy, not in a model-decision issue and not in an owner answer of the question queue is not found. Do not cite it, and do not guess whether it exists. A plan that rests on it has a decision finding: ask the owner with a question. A citation in another plan or issue does not count, also in an approved plan: find the entry itself.
- A decision id is `DL-<n>`. Use the next free id. Read it from the log. Do not recall it.
- A question id is `Q<n>`. The numbers continue across sessions. Read the last one from the question queue.
- The number of a question id is not an issue number: issue #n is no lead for `Q<n>`. Find a cited `Q<n>` in the question queue, in the titles of the decision issues, or with the `DL-<n>` that its answer names.
