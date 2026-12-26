# The decision log

- The decision log belongs to the architecture documents, not to the process documents. No file or folder under `ai-sdlc/` holds it, and no other file of `places/` names it: do not search for one.
- Its copy in the repository is the file of the decision records that `ai-sdlc/repository/knowledge/sources.md` names. Search it for the topic or the id. Do not read it whole.
- The copy is a mirror. Never edit it in a PR. A newer decision can be in the master only.
- The decision log is in parts. New entries go into the newest part. The index names it.
- A part is a table. Insert a row, then fill its cells from the last cell back.
- Start a new part when the newest part passes 30 kB of text.
- After a new entry: update both range markers in the part, and the range in the Drive index.
- A decision that two models agreed on, and that no person approved yet, is not in the log. It is an issue: `ai-sdlc/common-knowledge/decisions/model-decisions.md`. Search both places. The owner reviews the model decisions in one list: <action>tracker:list-model-decisions-to-review</action>.
- A cited `DL-<n>` that is not in the copy, not in a model-decision issue and not in an owner answer of the question queue is not found. Do not cite it, and do not guess whether it exists. A plan that rests on it has a decision finding: file a model decision. A citation in another plan or issue does not count, also in an approved plan: find the entry itself.
- A `DL-<n>` that an owner answer gave can be in the comment `ANSWER … Recorded as DL-<n>` of its decision issue before the copy has its row. In a single-job session, find that issue with <action>tracker:find-decision-answer</action>. In a worker run, ask for a `search` request with the `DL-<n>` id. A `search` request finds open issues only. When the copy has no row and the decision issue is closed, a worker run cannot read it: ask a person with a question. <action>tracker:find-question</action> with the `DL-<n>` id does not find it when the title of the issue names no id.
- A decision id is `DL-<n>`. Use the next free id. Read it from the log. Do not recall it.
- A session that has the tools of the tracker only cannot read the master. It adds no row and gives no `DL-<n>` id. It writes the line `DL row pending` in the decision record instead of the id.
- A decision record with the line `DL row pending` has no row in the log yet. A session that can read the master adds the row, then puts the `DL-<n>` id in the place of that line. Find these records with a search of the decision issues for the text `DL row pending`.
- A row of the log names its question as `Q<n>`, often with no link. In a single-job session, find the issue of the question with <action>tracker:find-question</action>. In a worker run, ask for a `search` request with the `Q<n>` id. Do not look for it in local folders.
- A question id is `Q<n>`. The numbers continue across sessions. Read the last one from the question queue.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
