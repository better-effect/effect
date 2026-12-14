# Inputs before execution

- Before the work of a state starts, check its inputs. Read each input from its authority, `ai-sdlc/common-knowledge/tracker/authorities.md`, not from a copy.
- An input that is missing, or that disagrees with its authority, stops the item. Do no work of the state: no commit, no push, no review and no verdict.
- A stopped item keeps its claim only for the hand-off. Post a comment that names the input and its authority, or the marker that the hand-off below names. Do the hand-off, and release the claim.

The inputs that each state needs:

- Plan review: a <fact>tracker.markers:plan-ready</fact> marker.
- Red: a plan verdict that approves.
- Red review: a <fact>tracker.markers:tests-ready</fact> marker.
- Green, code review and merge, when the history holds a <fact>tracker.markers:tests-ready</fact> marker: a frozen commit. Its authority is the `sha=` field of the newest <fact>tracker.markers:tests-ready</fact> marker that an approving test verdict reviewed. The <fact>tracker.markers:tests-frozen-a-line-in-the-pr-body</fact> line must name that commit. An item with no RED files has no frozen commit, and it needs none.
- Code review: a <fact>tracker.markers:implementation-ready</fact> marker.
- Merge: a code verdict that approves the current head sha.
- Every state: one stage label, and it agrees with the stage record, `ai-sdlc/common-knowledge/tracker/stage-record.md`.

The hand-off of a stopped item. Take the first line that is true:

- The stage label disagrees with the stage record, and the record gives one stage: move the label to that stage. Release with the reason `handoff`.
- The record gives no stage: ask a person, as rule 4 of `ai-sdlc/common-knowledge/tracker/precedence-on-conflict.md` says. Release with the reason `blocked`.
- The frozen commit has an authority, and the frozen-tests line is missing or names another commit: post the <fact>tracker.markers:frozen-line-missing</fact> marker with that commit and the approving test verdict, and move the issue to red review. The test review writes the line again with that commit, and moves the issue to green. Release with the reason `handoff`.
- The frozen commit has no authority: no approving test verdict reviewed the newest <fact>tracker.markers:tests-ready</fact> marker. Move the issue to red review. Release with the reason `handoff`.

After a repair:

- Only a verified commit restores the frozen commit: the `sha=` field of the approving test verdict, which is also the `sha=` field of the newest <fact>tracker.markers:tests-ready</fact> marker that it reviewed. A line that names another commit is still a mismatch.
- The repair permits exactly one execution. The run that stopped the item released its claim and does not continue. The next run must claim the item as usual. The claim lets in one run only, and that run reads the inputs again before it starts.
