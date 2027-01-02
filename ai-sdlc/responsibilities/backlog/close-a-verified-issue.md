# Close a verified issue

<when>

- A sweep runs.
- An issue has an approved verdict on a <fact>tracker.markers:verified</fact> marker, and no stage label.

</when>

<do>

- The job close-finished does this step with code. When the runner has that job, do nothing here: a person closes what the job leaves open.
- Close the issue as completed.

</do>

<then>

- Next state: closed.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`

</knowledge>
