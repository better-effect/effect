# Queue a PR

- Add the effect `queue-pr`.
- The queue refuses `--squash`.
- The input file of the queue state (`ai-sdlc/common-knowledge/review/queue-state.md`) is older than this request, so it cannot show the enrollment of this request. A later order reads it. When the PR is still awaiting enrollment after all required checks of the head passed, the auto-merge request did not enroll it. Add the effect `queue-pr` and then the effect `enqueue-pr`: the runner refuses `enqueue-pr` unless `queue-pr` comes right before it.
- The queue runs the full check and merges or ejects the PR.
- Never queue the PR of an issue with the label <fact>tracker.labels:system-change</fact>. Add the effect `comment` with the marker <fact>tracker.markers:ready-for-owner-merge</fact>, and after it the effect `add-label` with the label <fact>tracker.labels:waiting-on-a-person</fact>. A person approves the merge: `ai-sdlc/common-knowledge/pipeline/system-change.md`.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
