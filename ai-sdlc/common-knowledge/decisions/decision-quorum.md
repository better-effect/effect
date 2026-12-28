# Decision quorum

These rules say who may pick an option of a decision issue, what a picker may read, and what happens when no quorum can come. They are part of the one eligibility policy. That policy names this file for a decision issue.

## The quorum

- A decision issue needs two counted picks. The two picks come from two different worker ids. Each one runs on a top model. Neither one asked the question. This is the quorum.
- The top models are the families in the lines `Top model for decisions:` of the setup file of the models. A model id belongs to a family when the family is one of its words between hyphens.
- The worker id of a pick is its field `run=` before the `@`.
- A pick that is posted after two counted picks is void.
- The vendor is no limit. The two picks may come from one vendor, and that vendor may be the vendor of the asker. The two picks may come from one model family.
- Two preferences hold, and none of them blocks. Two different model families are better than one family twice. A pick of another vendor than the vendor of the asker is better than a pick of the same vendor. The runner sorts the lines of a slot by these two preferences, in this order.
- The runner config key `decide.quorum` names the rule that the runner applies. The work order states the rule in force for the run. When the work order and this file differ, the work order holds for that run.
- A decision issue in the state decide waits for its quorum. In the state approval it waits for a person. The labels file names both states. No item waits for the approval: the owner reviews later.

## Discovery by a runner slot

- The runner lists the candidates of each worker slot in every worker state. It adds decide for a slot of a top model.
- A decision issue in the state approval matches no state of any worker. A decision issue with the label <fact>tracker.labels:waiting-on-a-person</fact> is not pickable. Neither one gives a line.
- In the stage key of the pick order, decide comes first, before merge. A decision issue has no PR. So every line with an open PR still comes before it.
- A slot of a model that is no top model gets no line in decide. It keeps its lines in every other state.
- A slot of a model that the runner config key `decide.excludedModels` names gets no line in decide, also when it is a top model. It keeps its lines in every other state.
- Sample: the only open item is decision issue #<n> in decide. Worker W1 asked it. W1 and W2 run on one top model, and W3 runs on a model that is no top model. The list of W2 holds the one line #<n>. The lists of W1 and W3 are empty. The runner claims #<n> for W2. When #<n> moves to approval, no slot gets a line for it.

## The asker

- The body of a decision issue holds the line `Asker-worker: <worker id>` for each worker that wrote a part of the question. The runner adds the line of the run that files the issue. A worker that changes the question later adds its own line.
- A decision that the runner files from the question of a run ends with a line that holds the words `from the question of run <run id>`. That line names an asker too: the worker id of that run.
- The body also holds the line `Asker-vendor: <vendor>`. It serves the preference for another vendor, and it serves an older body with no worker id.
- An asker never picks. This holds also when its slot runs on another model later.
- An older body names no worker id of an asker. Then only a worker of another vendor than the asker vendor may pick, so that no asker picks by mistake.
- The asker vendor is unknown in each of these cases. The body has no `Asker-vendor:` line. The body has two or more such lines, and they name different vendors. The value is no vendor of the models setup file. Two lines that name the same vendor give one asker vendor.
- The asker is unknown when the body names no worker id of an asker and the asker vendor is unknown. An unknown asker blocks automatic voting. No model picks. The first agent that finds it escalates the decision to a person, as the section on an unreachable quorum says. It posts no pick and no <fact>tracker.markers:models-disagree</fact> marker.
- Sample: worker W1 on a model of vendor A asks, and the body names W1. Worker W2 on a top model of vendor A may pick. W1 may not. An older body says only `Asker-vendor: A`. Then W2 may not pick, and W3 on a top model of vendor B may. A body with `Asker-vendor: A` and `Asker-vendor: C` and no worker id has an unknown asker: no model picks.

## Which picks count

- Count one pick for each worker id: the oldest <fact>tracker.markers:pick</fact> marker of that worker id. The creation time decides. At the same second, the comment with the lower id is older. Each later pick marker of the same worker id is void.
- A pick marker of an asker is void.
- When the body names no worker id of an asker, a pick marker of the asker vendor is void.
- An older pick can come from a model that is no top model, or it can have no `run=` field. Such a pick counts when its vendor is not the asker vendor and no older pick marker has its vendor. So a decision that holds one counted pick of the older rule needs one more pick, and no pick is lost. No new pick of this kind comes, because the runner gives such a model no line.
- A void pick never counts toward the quorum and never makes a disagreement.
- A pick is also void when it fails a check of what a pick holds: the file decision-policy.md of this folder.
- The label <fact>tracker.labels:picked-by</fact> says that a pick of its vendor is there. It bars nobody, and it is no counted pick. The pick markers say which worker ids picked.
- A worker does not read the pick markers before its own post. The section on hidden picks forbids it. The runner reads them. It gives no line to a worker id that holds a pick, and no line at all when two picks count.
- After it posts its pick, the worker reads every comment. When an older pick marker of its worker id is there, its own pick is void. It adds the label of its vendor when the label is missing, and it posts no other marker on the decision.
- Sample: worker W2 on a top model of vendor B picks. The issue gets the label of vendor B. Worker W4 on the same model gets the line, and its pick counts too: the quorum is there. A later run of W2 gets no line. When a second pick of W2 is posted after all, it is void.

## Resolve the picks

- After its post, the worker reads every comment and counts the picks.
- Its pick is void: it does nothing more on the decision.
- One counted pick: the decision waits for the pick of another worker id.
- Two counted picks, and its own pick is the newer one: this worker resolves the decision. The same option makes an agreed decision. Two different options go to a person with the disagreement marker.
- Two counted picks, and its own pick is the older one: it does nothing more. The worker of the newer pick resolves.
- Only two counted picks that name different options make a disagreement. An unreachable quorum, an unknown asker, an unknown roster and a void pick never do.

## Hidden picks

- A pick stays hidden from each worker that has not posted its own pick on that decision issue. This narrows the read permission of that worker. It does not narrow the read permission of any other role.
- Before its pick, the worker reads only `inputs/issue.md` and `inputs/dependencies.json`. It reads no comment of the issue. It reads no trace note, no sweep note and no quorum marker of the issue.
- No agent copies the option or the reason of a pick into another place: no prompt, no brief, no body of an issue, no sweep note, no watch note, no trace note of another issue, and no quorum marker. A note names a decision issue by its number, with counts and vendors only.
- The runner posts the trace note at the end of the run. The trace note names the own option of the picker only.
- After the post, the picker may read every pick. The worker that resolves the decision and the person at the question desk read every pick, with each reason.
- A worker that read a pick of the issue before its own post posts no pick. The outcome is `failed` with the release reason `stopped`. Its result names the read in a `stop` entry of the trace, without the option and the reason. Its worker id holds no pick, so a later run of its slot may pick.
- Sample: the pick of vendor B holds the reason "seed-7 rationale". The prompt of the worker of vendor C and its trace before its own post do not hold "seed-7". The worker of C posts its pick, reads the comments, finds two counted picks, and resolves. Now it reads "seed-7". The person at the question desk reads it too.

## The slots for a decision

- The roster is the worker slots of each live runner: the slots of each <fact>tracker.markers:contribute-start</fact> line on the sweep log that has no <fact>tracker.markers:contribute-end</fact> line of the same start. A slot with the ending `:not-started` or `:job` does not count.
- The model of a slot is in its slot line. The worker id of a slot is `<login>/<machine>/<slot>` of its start line.
- The needed count is two minus the counted picks.
- The eligible slots are the slots of the roster on a top model, minus the askers, minus the worker ids that hold a pick. When the body names no worker id of an asker, the slots of the asker vendor leave too.
- The slots are short when the eligible slots are fewer than the needed count. The missing count is the needed count minus the number of eligible slots.
- Capacity loss is no shortness. An eligible slot counts also when it is busy: its run works another item, waits in the queue, is stuck, or waits for an outage breaker or a rate limit. The decision waits for that slot.
- The roster is unknown in each of these cases. The list of slots fails to load. It loads with no slot. An unknown roster is no shortness and no disagreement.
- Sample with enough slots: the roster has W1 and W2 on one top model and W3 on another. W1 asks. The eligible slots are W2 and W3. The needed count is two. The slots are not short. When W3 works another item, they are still not short: the decision waits for W3.
- Sample with too few slots: the roster has W1 and W2 on top models and W5 on another model. W1 asks. The only eligible slot is W2. The needed count is two. One slot is missing. When W2 has picked, the needed count is one, and no eligible slot is left: one slot is missing.

## An unreachable quorum

- The sweep checks each decision issue in the state decide once in each pass. It skips an issue with the label <fact>tracker.labels:waiting-on-a-person</fact>.
- The slots are short: post one <fact>tracker.markers:quorum</fact> marker with `short`.
- The slots are not short, and the newest quorum marker of the issue is `short`: post one quorum marker with `reachable`. When no quorum marker is there, or the newest one is `reachable`, post nothing.
- The roster is unknown: post nothing. The pass neither counts nor resets the run of short passes.
- The run of short passes is the `short` quorum markers after the newest of these: a `reachable` quorum marker, a counted pick, and an <fact>tracker.markers:answer</fact> marker. When the two newest markers of the run name the same roster, the same picks and the same missing count, nothing changed between two passes: the quorum is unreachable.
- In a quorum marker, `picked` holds the vendors of the counted picks, `roster` the vendors of the eligible slots, and `missing` the missing count. `asker` is `unknown` when no line names the asker vendor.
- These cases make the quorum unreachable at once. They need no pass:
  - The asker is unknown.
  - Two picks count, no run holds the decision, and no agreement and no disagreement follows. The run of the newer pick ended too early.
  - Two pick markers of two worker ids are there, no run holds the decision, and one of them fails a check of what a pick holds. The runner counts both and gives no further line.
- An unreachable quorum goes to a person as one question. The question uses the question format. It names the asker vendor, the vendors of the picks, the vendors of the eligible slots, the missing count and the case of the list above. It names no option and no reason of a pick. The issue gets the label <fact>tracker.labels:waiting-on-a-person</fact>. Post no disagreement marker.
- One question for each wait. Before you ask, read the issue. When a <fact>tracker.markers:question</fact> marker with no answer after it is there, or the issue waits on a person, ask nothing.
- The items that wait for the decision stay as they are. The author states still ignore an open decision issue.
- Sample: on a team with two slots on top models, one of them asks. Pass 1 and pass 2 each find one slot missing. Each posts a `short` quorum marker. The two markers are equal, so pass 2 posts one question with the wait label. Pass 3 sees the wait label and skips the issue. One question exists.
- Sample: pass 2 cannot load the list of slots. It posts nothing, and it posts no disagreement marker. Passes 1 and 3 find one slot missing. Pass 3 finds two equal `short` markers and asks.

<setup>

- `ai-sdlc/repository/config/models.md`
- `ai-sdlc/setup/sessions.md`
- `ai-sdlc/setup/tracker.md`

</setup>
