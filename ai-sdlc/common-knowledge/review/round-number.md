# Round number

- The round number of a verdict is the count of the earlier verdicts of the same stage on the item, plus one. Plan review, red review and code review each have their own count.
- A verdict of another stage never counts. For example, an item with two plan review verdicts and no red review verdict gets red review round 1.
- Only a posted verdict counts. A claim, a `released` marker or a trace marker of a review that posted no verdict is no round.
- The third line of a verdict names its stage: `stage=<plan-review|red-review|code-review>` (`ai-sdlc/common-knowledge/review/reviews-and-verdicts.md`). An older verdict without that line has the stage of the newest author marker before it: after `PLAN READY` or `VERIFIED`, plan review; after `RED READY`, red review; after `GREEN READY`, code review.
- Every verdict of the stage counts: the verdict of a person too, and a verdict on the PR as well as one on the issue.
- A plan gap does not start the count again. An approval does not start it again either: a new plan after an approved round continues the count. A verdict on an older commit counts.
- The limit of review rounds uses a count of its own: the verdicts of the stage after the newest approval of that stage. With no approval, it counts every verdict of the stage. This count never changes the round number.
- When a verdict on the item already holds that number, use the highest round on the item plus one. A round number is never used twice.
- A new plan does not start the red review count or the code review count again. For example, red review round 2 stands on the item, then a plan gap and a new plan come. The next red review verdict is round 3, never round 1 or 2.
- The round of a "plan ready", "tests ready" or <fact>tracker.markers:implementation-ready</fact> marker is the count of the earlier markers of the same kind on the item, plus one. A plan gap does not start this count again.
- A marker is a comment whose first line starts with the marker text. A plan round that stands in a comment with another first line is no marker: do not count it.
- Count the markers, not the round numbers in them. Earlier markers can hold wrong numbers. When a marker of the same kind already holds your number, use the highest round of that kind plus one.
- The round in a "plan ready", "tests ready" or <fact>tracker.markers:implementation-ready</fact> marker does not change this count.
- The round of a `DISPUTE` marker is the count of the earlier `DISPUTE` markers on the item, plus one. It is not the round of a RED READY or of a verdict. The round of a `DISPUTE ACCEPTED` or a `DISPUTE REJECTED` marker is the round of the `DISPUTE` marker that it answers. The RED READY after an accepted dispute counts as the markers above say.
- The count of the markers and the count of the verdicts are two counts. They can differ. Each marker or verdict uses its own count.
