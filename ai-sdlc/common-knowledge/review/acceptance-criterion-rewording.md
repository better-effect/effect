# Rewording an acceptance criterion

- When the planner, the reviewer and the author all agree on a rewording, it is a fix finding. In a plan review the planner is the author, so two agree: the planner and the reviewer.
- The reviewer records it with the <fact>tracker.markers:criterion-reworded</fact> marker. When a finding asked for the new text and the verdict came with no marker, the planner posts the marker before its <fact>tracker.markers:plan-ready</fact> marker.
- The marker is an own effect `comment` beside each verdict, also with a verdict that requests changes for another finding: the next plan round then keeps the agreed text.
- A count that main moved is a `[note]` line.
- Otherwise it is a finding that needs a decision.
- The first text of a criterion is in the oldest entry of the body history of the issue: `inputs/body-history.json`. An owner answer that keeps a criterion "as first written" means that text, not a later edit of the body. Quote it in the plan.
