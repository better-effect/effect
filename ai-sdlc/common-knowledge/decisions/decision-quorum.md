# Decision quorum

These rules say who may pick an option of a decision issue, what a picker may read, and what happens when no quorum can come. They are part of the one eligibility policy. That policy names this file for a decision issue.

## The quorum

- A pick that is posted after two counted picks is void.
- A decision issue needs two counted picks. The two picks come from two different vendors. Neither vendor is the vendor of the asker. This is the quorum.
- The vendor counts, not the model. Two models of one vendor are one vendor. The setup file of the models names the vendor of each model id.
- A decision issue in the state decide waits for its quorum. In the state approval it waits for a person. The labels file names both states.

## Discovery by an unattended worker

- An unattended worker is a run whose prompt names no activity. It lists its candidates in every worker state and in decide. Give <action>pick:next</action> the states `plan,plan-review,red,red-review,green,code-review,merge,decide`. Without `decide` in the list, the tool lists no decision issue.
- A run whose prompt names activities lists only the states of those activities. No activity has the state decide. So a worker with only the activity red gets no decision line.
- A decision issue in the state approval matches no state of any worker. A decision issue with the label <fact>tracker.labels:waiting-on-a-person</fact> is not pickable. Neither one gives a line.
- In the stage key of the pick order, decide comes first, before merge. A decision issue has no PR. So every line with an open PR still comes before it.
- Sample: the only open item is decision issue #7 in decide. Its asker vendor is A. An unattended worker of vendor B lists every state and decide. Its list holds the one line #7. It claims #7. A worker of vendor B with only the activity red runs the same tool with `--states red`. Its list is empty. When #7 moves to approval, the unattended worker of B gets no line either.

## The asker vendor

- The body of a decision issue holds the line `Asker-vendor: <vendor>`. That vendor is the asker vendor.
- No model of the asker vendor picks. This holds for every model of that vendor, also for a model other than the model of the asker.
- Every other vendor may pick, when the next section allows it.
- The asker vendor is unknown in each of these cases. The body has no `Asker-vendor:` line. The body has two or more such lines, and they name different vendors. The value is no vendor of the models setup file. Two lines that name the same vendor give one asker vendor.
- An unknown asker vendor blocks automatic voting. No model picks. The first agent that finds it escalates the decision to a person, as the section on an unreachable quorum says. It posts no pick and no <fact>tracker.markers:models-disagree</fact> marker.
- Sample: model A1 of vendor A asks. A worker on model A2 of vendor A may not pick, also when the line names only the vendor. A worker of vendor B may pick. A body with `Asker-vendor: A` and `Asker-vendor: C` has an unknown asker vendor: no model picks.

## Represented vendors

- A vendor is represented on a decision issue when a <fact>tracker.markers:pick</fact> marker with its vendor in the `vendor=` field is on the issue, or when the label <fact>tracker.labels:picked-by</fact> of that vendor is on it. One of the two is enough.
- A represented vendor never picks again on that issue. A missing label does not lift this: the pick marker still represents its vendor. A label with no pick marker excludes its vendor too, but it is no counted pick.
- Count one pick for each vendor: the oldest pick marker of that vendor. The creation time decides. At the same second, the comment with the lower id is older. Each later pick marker of the same vendor is void.
- A pick marker of the asker vendor is void too.
- A void pick never counts toward the quorum and never makes a disagreement.
- A pick is also void when it fails a check of what a pick holds: the file decision-policy.md of this folder.
- Before its pick, a worker checks the represented vendors by the labels only. The next section forbids it to read the comments. After it posts its pick, it reads every comment. When an older pick marker of its vendor is there, its own pick is void. It adds the label of its vendor when the label is missing, and it posts no other marker on the decision.
- Sample: two workers on models B1 and B2 of vendor B claim and post at the same time. The pick of B1 is two seconds older. It counts. The pick of B2 is void. Later a run deletes the label of vendor B. A worker on model B3 gets the line, posts its pick and then reads the comments. It finds the older pick of B1. Its pick is void, and it adds the label of B again. Vendor B still has one counted pick.

## Resolve the picks

- After its post, the worker reads every comment and counts the picks.
- Its pick is void: it does nothing more on the decision.
- One counted pick: the decision waits for the pick of another vendor.
- Two counted picks, and its own pick is the newer one: this worker resolves the decision. The same option makes an agreed decision. Two different options go to a person with the disagreement marker.
- Two counted picks, and its own pick is the older one: it does nothing more. The worker of the newer pick resolves.
- Only two counted picks that name different options make a disagreement. An unreachable quorum, an unknown asker vendor, an unknown roster and a void pick never do.

## Hidden picks

- A pick stays hidden from each worker that has not posted its own pick on that decision issue. This narrows the read permission of that worker. It does not narrow the read permission of any other role.
- Before its pick, the worker reads the body, the labels and the dependencies of the issue with <action>tracker:read-issue-without-comments</action> and <action>tracker:list-dependencies</action>. It reads no comment of the issue. It does not use <action>tracker:read-issue</action>, which returns every comment. It reads no trace note, no sweep note and no quorum marker of the issue.
- No agent copies the option or the reason of a pick into another place: no prompt, no brief, no body of an issue, no sweep note, no watch note, no trace note of another issue, and no quorum marker. A note names a decision issue by its number, with counts and vendors only.
- A picker posts its trace note after its pick. The trace note names its own option only.
- After the post, the picker may read every pick. The worker that resolves the decision and the person at the question desk read every pick, with each reason.
- A worker that read a pick of the issue before its own post posts no pick. It releases the claim with the reason `stopped`. Its trace note names the read in a `stop` line, without the option and the reason. Its vendor stays unrepresented, so a later run of its vendor may pick.
- Sample: the pick of vendor B holds the reason "seed-7 rationale". The prompt of the worker of vendor C and its trace before its own post do not hold "seed-7". The worker of C posts its pick, reads the comments, finds two counted picks, and resolves. Now it reads "seed-7". The person at the question desk reads it too.

## Vendor diversity

- The roster is the list of slots: <action>sessions:list-slots</action>. A slot counts when its scheduled task is on and its brief makes it work unattended with no activity. Only such a slot lists decision issues.
- The vendor of a slot is the vendor of its slot line. When the line names none, the models setup file gives it from the model id.
- The needed count is two minus the counted picks.
- The eligible vendors are the vendors of the roster, minus the asker vendor, minus the represented vendors.
- Diversity is short when the eligible vendors are fewer than the needed count. The missing count is the needed count minus the number of eligible vendors.
- Capacity loss is no shortness. A slot of an eligible vendor counts also when it is busy: its run works another item, waits in the queue, is stuck, or waits for an outage breaker or a rate limit. The decision waits for that slot.
- The roster is unknown in each of these cases. The list of slots fails to load. It loads with no slot. A slot has no vendor, and the vendors that are known give short diversity. An unknown roster is no shortness and no disagreement.
- Sample with three vendors: the roster has slots of A, B and C. A asks. The eligible vendors are B and C. The needed count is two. Diversity is not short. When the slot of C works another item, diversity is still not short: the decision waits for C.
- Sample with too few vendors: the roster has slots of A and B. A asks. The only eligible vendor is B. The needed count is two. One vendor is missing. When the roster holds two slots of vendor B on two models, one vendor is still missing. When B has picked, the needed count is one, and no eligible vendor is left: one vendor is missing.

## An unreachable quorum

- The sweep checks each decision issue in the state decide once in each pass. It skips an issue with the label <fact>tracker.labels:waiting-on-a-person</fact>.
- Diversity is short: post one <fact>tracker.markers:quorum</fact> marker with `short`.
- Diversity is not short, and the newest quorum marker of the issue is `short`: post one quorum marker with `reachable`. When no quorum marker is there, or the newest one is `reachable`, post nothing.
- The roster is unknown: post nothing. The pass neither counts nor resets the run of short passes.
- The run of short passes is the count of `short` quorum markers after the newest of these: a `reachable` quorum marker, a counted pick, and an <fact>tracker.markers:answer</fact> marker. When the run reaches <fact>limits:quorum-passes</fact>, the quorum is unreachable.
- An unknown asker vendor makes the quorum unreachable at once. It needs no pass.
- An unreachable quorum goes to a person as one question. The question uses the question format. It names the asker vendor, the represented vendors, the vendors of the roster and the missing count. It names no option and no reason of a pick. The issue gets the label <fact>tracker.labels:waiting-on-a-person</fact>. Post no disagreement marker.
- One question for each wait. Before you ask, read the issue. When a <fact>tracker.markers:question</fact> marker with no answer after it is there, or the issue waits on a person, ask nothing.
- The items that wait for the decision stay as they are. The author states still ignore an open decision issue.
- Sample: on a team with slots of A and B, A asks. Pass 1, pass 2 and pass 3 each find one vendor missing. Each posts a `short` quorum marker. Pass 3 counts three and posts one question with the wait label. Pass 4 sees the wait label and skips the issue. One question exists.
- Sample: pass 2 cannot load the list of slots. It posts nothing, and it posts no disagreement marker. Passes 1, 3 and 4 find one vendor missing. Pass 4 counts three `short` markers and asks.

<setup>

- `ai-sdlc/repository/config/models.md`
- `ai-sdlc/setup/sessions.md`
- `ai-sdlc/repository/setup/pick.md`
- `ai-sdlc/setup/tracker.md`

</setup>
