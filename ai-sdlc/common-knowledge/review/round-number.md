# Round number

- The round number of a verdict is the count of the earlier verdicts of the same stage, plus one.
- The third line of a verdict names its stage: `stage=<plan-review|red-review|code-review>` (`ai-sdlc/common-knowledge/review/reviews-and-verdicts.md`). An older verdict without that line has the stage of the newest author marker before it: after `PLAN READY` or `VERIFIED`, plan review; after `RED READY`, red review; after `GREEN READY`, code review.
- Every verdict of the stage counts: the verdict of a person too, and a verdict on the PR as well as one on the issue.
- A plan gap does not start the count again. An approval does not start it again either: a new plan after an approved round continues the count. A verdict on an older commit counts.
- When a verdict on the item already holds that number, use the highest round on the item plus one. A round number is never used twice.
- For RED review, count only the verdicts after the newest <fact>tracker.markers:plan-ready</fact> marker. The rule of the line above still holds: when an earlier RED review verdict on the item already holds the counted number, use the highest RED review round on the item plus one.
- The round of a "plan ready", "tests ready" or <fact>tracker.markers:implementation-ready</fact> marker is the count of the earlier markers of the same kind on the item, plus one. A plan gap does not start this count again.
- A marker is a comment whose first line starts with the marker text. A plan round that stands in a comment with another first line is no marker: do not count it. A plan run on #2632 found rounds 2 and 3 in such comments and had to guess (14 Dec).
- Count the markers, not the round numbers in them. Earlier markers can hold wrong numbers. When a marker of the same kind already holds your number, use the highest round of that kind plus one.
- The round in a "plan ready", "tests ready" or <fact>tracker.markers:implementation-ready</fact> marker does not change this count.
- The round of a `DISPUTE` marker is the count of the earlier `DISPUTE` markers on the item, plus one. It is not the round of a RED READY or of a verdict. The round of a `DISPUTE ACCEPTED` or a `DISPUTE REJECTED` marker is the round of the `DISPUTE` marker that it answers. The RED READY after an accepted dispute counts as the markers above say. Runs on #773 and #1158 used round 1 and round 4 for disputes of the same kind (14 Dec).
- The count of the markers and the count of the verdicts are two counts. They can differ. Each marker or verdict uses its own count.
