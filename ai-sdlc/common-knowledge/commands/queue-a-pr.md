# Queue a PR

- Add the effect `queue-pr`.
- The queue refuses `--squash`.
- Then read the queue state (`ai-sdlc/common-knowledge/review/queue-state.md`). When the PR is still awaiting enrollment after all required checks of the head passed, the auto-merge request did not enroll it. Enroll it with the effect `enqueue-pr`.
- The queue runs the full check and merges or ejects the PR.
- Never queue the PR of an issue with the label <fact>tracker.labels:system-change</fact>. Add the effect `add-label` with the label <fact>tracker.labels:waiting-on-a-person</fact>. A person approves the merge: `ai-sdlc/common-knowledge/pipeline/system-change.md`.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
