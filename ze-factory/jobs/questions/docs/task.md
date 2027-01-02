# Task: route the open questions

<steps>

1. When your prompt names no job order, or the team state file of the order is missing, this pass has no lease: tell the person to start the runner with its flag `--jobs questions`: the runner then runs the questions slot beside its worker slots and gives it a job order. Then stop. A job order proves that the runner holds the lease of this pass. Do not check the lease lines of the team state file: a failed read of the tracker can leave them out.
2. `ze-factory/jobs/questions/docs/name-the-cause-of-a-question.md`
3. `ai-sdlc/responsibilities/waiting-on-a-person/re-route-a-waiting-question.md`
4. `ze-factory/jobs/questions/docs/ask-for-a-wait-with-no-question.md`
5. `ai-sdlc/responsibilities/decide/check-the-quorum-of-a-decision.md`
6. `ai-sdlc/responsibilities/waiting-on-a-person/file-the-enforcing-issue.md`
7. Never write an answer or speak for the owner. For steps 2 to 6, work only the items of `inputs/questions.json` that name the page of that step. Keep the order of the steps, even when the file lists the items in another order. After step 6, go back to your task and do not take the next file of that page.

</steps>
