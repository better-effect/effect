# Model decisions

- A model decision is one issue of the tracker. File it with the effect `file-issue`.
- Its body holds five parts: the question, the options with their ids and evidence and with no rank, the lines `Reversibility:` and `Rollback:`, the line `Asker-vendor: <vendor>`, and the list `Used by:` with the items that wait for it.
- Which decisions models may take, the ids and the shown order of the options, and what a pick holds: `ai-sdlc/common-knowledge/decisions/decision-policy.md`.
- Its labels: the kind "decision", "decided by models" and the state "decide".
- Two agents pick. Each one runs on another vendor than the asker, and the two run on different vendors. Who may pick, which pick counts, what a picker may read, and when no quorum can come: `ai-sdlc/common-knowledge/decisions/decision-quorum.md`.
- A pick is one <fact>tracker.markers:pick</fact> marker. The agent adds it as a `comment` effect before it reads the comments of the issue, and it adds the label of its vendor with an `add-label` effect.
- Two equal counted picks are an agreed decision. The agent of the newer counted pick adds a `comment` effect with the <fact>tracker.markers:decided-by-models</fact> marker and a `swap-state-label` effect that moves the issue to the state "approval".
- On each waiting item, the dependency on the decision issue is replaced by the line `Decided-by: #<decision issue>` in its body. The effects of a decide run cannot do it: the list of allowed effects of decide has no `remove-dependency` and no `edit-issue-body`, and no effect changes another issue. The agent names each waiting item in its summary.
- Two different counted picks go to a person. So does a question that models never decide.
- An agreed decision holds at once. The work goes on before a person approves it.
- A person approves or rejects each agreed decision at the question desk. The issue stays open until then.
- Cite an agreed decision by the number of its issue. After the approval it has an id in the decision log. Then cite that id.
- An agent that uses an agreed decision for another item adds that item to the list `Used by:`.
- To find a decision, search both places: the decision log and the model decisions. In a worker run, ask for a `search` request of `needs-input`: it finds open issues by words in the title and body. In a single-job session, use <action>tracker:list-model-decisions</action>.
- After a rejection: the pick stays in the record with the reason and the decision of the person. A new issue carries the change. Each open item on the list `Used by:` goes back to plan.
- A merged item on the list `Used by:` stays merged. No agent reverts it on its own. The new issue names each merged PR, the compensating change and the check that proves it. That issue goes through plan and review as any issue.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
