# Precedence on conflict

Apply the first rule that settles the conflict:

1. The commit wins over the time. An approval binds to the commit in its `sha=` field. When the head sha is not that commit, the approval approves nothing on the head. The time of the verdict does not matter: a verdict that is newer than the push still approves only its own commit. The same holds for a test verdict and a newer <fact>tracker.markers:tests-ready</fact> marker.
2. The authority wins over a copy: `ai-sdlc/common-knowledge/tracker/authorities.md`. A label, an assignee, a PR body line, a status or a note never overrides its authority. Repair the copy from the authority. The stage label is the exception: it decides the pick and the route, and only the heal pass proposes its repair (`ai-sdlc/common-knowledge/tracker/authorities.md`).
3. A newer record wins over an older record of the same authority, by `created_at`. An edit does not make a record newer.
4. When the authority gives no answer, nobody guesses. The item does no work until a person reviews it.

Samples:

- A code verdict approves commit `A`. Later a push makes `B` the head. Then a second comment says the approval stands. The head `B` has no approval: rule 1. The item goes back to code review.
- An issue holds the label of the green state, and no approving test verdict names the commit of the newest <fact>tracker.markers:tests-ready</fact> marker. The green state misses an input, the frozen commit. Green stops the item, and the item goes to red review, as the check of the inputs before execution says.
- An issue holds two stage labels, and its history holds no stage marker. The stage record gives no answer: rule 4. Do not keep one label and remove the other. The runner asks a person before the claim: it adds the label <fact>tracker.labels:waiting-on-a-person</fact> and posts one <fact>tracker.markers:needs-a-person</fact> marker that names both labels.
