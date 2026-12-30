# Inputs before execution

- Before the work of a state starts, check its inputs. Read each input from its authority, `ai-sdlc/common-knowledge/tracker/authorities.md`, not from a copy.
- An input that is missing, or that disagrees with its authority, stops the item. Do no work of the state: no commit, no push, no review and no verdict.
- The input of the state is missing (the list below names it for each state): the runner takes the item with no model turn. It adds the label <fact>tracker.labels:waiting-on-a-person</fact>, ends the run `blocked`, and writes one `NEEDS-HUMAN` line that names the input. The item is not counted as a failed run. No model reads this case.
- A stopped item keeps its claim only for the hand-off. Add the effect `comment` that names the input and its authority, or the marker that the hand-off below names. Do the hand-off. The outcome and the release reason are the ones that the hand-off names.

The inputs that each state needs:

- Plan review: a <fact>tracker.markers:plan-ready</fact> marker, or a <fact>tracker.markers:verified</fact> marker on a verify-only or delivered issue.
- Red: a plan verdict that approves.
- Red review: a <fact>tracker.markers:tests-ready</fact> marker.
- Green, code review and merge, when the history holds a <fact>tracker.markers:tests-ready</fact> marker: a frozen commit. Its authority is the `sha=` field of the newest <fact>tracker.markers:tests-ready</fact> marker that an approving test verdict reviewed. The <fact>tracker.markers:tests-frozen-a-line-in-the-pr-body</fact> line must name that commit. An item with no RED files has no frozen commit, and it needs none: the approved plan counts as the approval of the unchanged tests, so GREEN starts with no RED READY marker and no test verdict, and the frozen-commit check does not apply.
- Code review: a <fact>tracker.markers:implementation-ready</fact> marker.
- Every state: exactly one stage label. The label decides the route. A move that a route makes, for example a plan gap or a merge withdrawal, is no missing input. The heal pass compares the label with the stage record, not this check.

The hand-off of a stopped item. Take the first line that is true:

- The issue holds two or more stage labels: ask a person, as rule 4 of `ai-sdlc/common-knowledge/tracker/precedence-on-conflict.md` says: add the effect `comment` with the marker <fact>tracker.markers:question</fact> and the effect `add-label` with the label <fact>tracker.labels:waiting-on-a-person</fact>. The outcome is `blocked` with the release reason `blocked`.
- The frozen commit has an authority, and the tests-frozen line is missing or names another commit: add the effect `comment` with the marker <fact>tracker.markers:frozen-line-missing</fact>, that commit and the approving test verdict, then the effect `swap-state-label` to red review, with the row `stop-frozen-line-missing`. The test review writes the line again with that commit, and moves the issue back to the state it was in before the marker. The outcome is `handed-off` with the release reason `handoff`.
- The frozen commit has no authority: no approving test verdict reviewed the newest <fact>tracker.markers:tests-ready</fact> marker. Add the effect `comment` with the marker `none` that names the missing authority, then the effect `swap-state-label` to red review, with the row `stop-frozen-commit-missing`. The outcome is `handed-off` with the release reason `handoff`.
- A missing input that is not on the list above: do not stop here. The route of the state handles it, for example a new head in merge. Go on to that route. An input that a `<contract>` names in its `inputs` field is not "any other": the outcome is `blocked` with the release reason `blocked`, and a <fact>tracker.markers:question</fact> comment names the input.

After a repair:

- Only a verified commit restores the frozen commit: the `sha=` field of the approving test verdict, which is also the `sha=` field of the newest <fact>tracker.markers:tests-ready</fact> marker that it reviewed. A line that names another commit is still a mismatch.
- The repair permits exactly one execution. The run that stopped the item released its claim and does not continue. The next run must claim the item as usual. The claim lets in one run only, and that run reads the inputs again before it starts.
