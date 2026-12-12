# Round number

- The round number of a verdict is the count of the earlier verdicts of the same stage, plus one.
- For RED review, count only the verdicts after the newest <fact>tracker.markers:plan-ready</fact> marker.
- The round in a "plan ready", "tests ready" or <fact>tracker.markers:implementation-ready</fact> marker does not change this count.
