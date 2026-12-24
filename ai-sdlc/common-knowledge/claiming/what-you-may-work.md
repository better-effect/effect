# What you may work

- You may work every state. Every model may take every state. The limits below hold.
- This file is the one eligibility policy. The pick tool, the check before a claim and the check before a verdict or a ready marker all apply it. When another file or the output of a tool disagrees with this file, this file holds.

- Check eligibility on one snapshot of the item. A snapshot is one read of every marker and every verdict of the item, on all pages of the issue and of its PR. Every author marker is on the issue: `PLAN READY`, `VERIFIED`, `RED READY` and `GREEN READY`. The plan verdicts are on the issue. The verdicts of red review and code review are on the PR.
- On the same snapshot, every check gives the same answer. The pick tool, the check before the claim and the check before the verdict use the same rules of this file.
- When a page does not load, eligibility is unknown. Unknown means that you may not work the item. Before the claim, the runner takes the next line. After the claim, the outcome is `failed` with the release reason `stopped`.
- A permission holds only for its snapshot. The runner reads the item again before it posts your verdict or your ready marker. When a new author marker, a new contributor or a new head is there, it checks again. The earlier permission does not carry over. When the new check says that you may not work the item, the outcome is `failed` with the release reason `stopped`, and you post no verdict.

- The contributors of an artifact are the worker ids of every marker that wrote or changed it, in every round:
  - The plan: each <fact>tracker.markers:plan-ready</fact> marker, and the comment author of each <fact>tracker.markers:verified</fact> marker.
  - The tests: each <fact>tracker.markers:tests-ready</fact> marker and each <fact>tracker.markers:dispute-accepted</fact> marker.
  - The code: each <fact>tracker.markers:implementation-ready</fact> marker.
- An older marker can name no worker id in `planner=` or `worker=`. A marker of an older form names it in `author=`: that id is the contributor. A marker with no id at all takes the worker id and the model of a claim only in one case: the claim is of the stage that writes the artifact, it is the newest claim or released marker before the marker, and the marker stands before the end of its lease. In each other case the contributors are unknown, and no worker reviews the artifact until a person names the author.
- A contributor stays a contributor. A newer marker by another worker id does not remove an older contributor. The first writer of the tests can show only on the first page of the comments, so read every page.

- Never review an artifact when your worker id is one of its contributors. This holds in plan review, red review and code review. It holds also when the head, the round or the model of your session differ from those of your contribution.
- For example, worker A writes round 1 of a plan. Worker B writes round 2. A may not review round 2 or a later round, also with a new model. Worker C is no contributor: C may review when the vendor rules below allow it.
- Never write the implementation of an item when your worker id is a contributor of its tests. A newer writer of the tests does not lift this limit.
- A verdict that requests changes has findings. Its worker id never authors a later round of that item, in any state. Never answer findings that you wrote.
- The author of an artifact may write its later rounds, also after another worker posted the verdict of a round. Only the limits of this section stop it.
- A verdict that approves with no finding: its worker id may author a later round of that item only in a later run (`ai-sdlc/common-knowledge/claiming/runs-and-slots.md`).
- From round 3 of a review stage, a worker id that posted a verdict of that stage on the item may not review the item again in that stage. A verdict of another stage does not count. A different worker id may review, also with the same model.
- Only a posted verdict counts as a review. A claim, a `released` marker or a trace marker of a review with no verdict excludes nobody.
- No vendor rule, fallback or grant lifts the limits of this section. When every available reviewer is a contributor, the review waits for a reviewer with another worker id.

- The author models of an artifact are the model of the newest author marker and the model of the newest work commit. They differ when that marker is a merge or another round with no work commit of its own. The model of a `VERIFIED` marker is the model of its comment author. The setup file names the vendor of each model.
- A review has one of these independence levels, from the best to the worst:
  1. `cross-vendor`: your vendor is not the vendor of an author model.
  2. `same-vendor`: your vendor is the vendor of an author model, and the setup file names your vendor as a same-vendor reviewer.
  3. `granted`: your vendor is the vendor of an author model, the setup file does not name your vendor as a same-vendor reviewer, and a valid <fact>tracker.markers:review-grant</fact> marker names you. A grant is valid only for its stage, its head and its reviewer worker id.
  4. `waived`: the review has none of the levels above, or an author model is unknown, and the runner started the run with its flag `--any-reviewer`. It is no independent review. A grant check reads it as no review. A `waived` verdict moves a stage only in a run that started with that flag. In any other run it is no verdict.
- With none of these levels, you may not review the artifact.
- A `cross-vendor` reviewer and a `same-vendor` reviewer outrank a `granted` reviewer. A grant reserves nothing. While a grant stands, a reviewer of a better level may claim the line. When a reviewer of a better level holds a live claim, or posted a verdict on the head of the grant, the granted reviewer does not review.
- A dispute is no review. The RED run that accepts or rejects a dispute may run on the vendor or the model of the dispute author.

- A decision issue: take it only when your vendor is not the vendor of the asker and not a represented vendor, as the labels show before the pick. The rules of the asker vendor, of represented vendors and of hidden picks: `ai-sdlc/common-knowledge/decisions/decision-quorum.md`.

<setup>

- `ai-sdlc/repository/config/models.md`

</setup>
