# Task: run a sweep

<steps>

1. When your prompt names no job order, or the team state file of the order is missing, this pass has no lease: tell the person to start the runner with its flag `--jobs sweep`: the runner then runs the sweep slot beside its worker slots and gives it a job order. Then stop. A job order proves that the runner holds the lease of this pass. Do not check the lease lines of the team state file: a failed read of the tracker can leave them out.
2. `ai-sdlc/responsibilities/sessions/collect-the-state.md`
3. `ai-sdlc/responsibilities/open-pr/give-an-issue-to-a-pr.md`
4. `ai-sdlc/responsibilities/open-pr/note-a-second-process-pr.md`
5. `ai-sdlc/responsibilities/open-pr/reopen-a-waiting-process-pr.md`
6. `ai-sdlc/responsibilities/open-pr/name-the-mover-of-a-pr.md`
7. `ai-sdlc/responsibilities/open-pr/update-a-branch-that-is-behind.md`
8. `ai-sdlc/responsibilities/any-stage/return-a-broken-pr-before-code-review.md`
9. `ai-sdlc/responsibilities/sessions/report-a-hanging-session.md`
10. `ai-sdlc/responsibilities/sessions/name-a-stuck-run.md`
11. `ai-sdlc/responsibilities/backlog/give-an-issue-a-priority.md`
12. `ai-sdlc/responsibilities/backlog/take-an-issue-into-planning.md`
13. `ai-sdlc/responsibilities/any-stage/close-a-finished-epic.md`
14. `ai-sdlc/responsibilities/backlog/close-a-verified-issue.md`
15. `ai-sdlc/responsibilities/backlog/close-a-not-needed-issue.md`
16. `ai-sdlc/responsibilities/backlog/close-a-happened-event.md`
17. `ai-sdlc/responsibilities/any-stage/file-a-promised-follow-up.md`
18. `ai-sdlc/responsibilities/any-stage/catch-a-missed-escalation.md`
19. `ai-sdlc/responsibilities/waiting-on-a-person/re-route-a-waiting-question.md`
20. `ai-sdlc/responsibilities/work/handle-a-refused-write.md`
21. `ai-sdlc/responsibilities/waiting-on-a-person/rebuild-the-question-queue.md`
22. `ai-sdlc/responsibilities/any-stage/read-facts-back-before-you-report.md`
23. `ai-sdlc/responsibilities/decide/check-the-quorum-of-a-decision.md`
24. `ai-sdlc/responsibilities/sessions/write-the-sweep-note.md`
25. In each file, do the work only when its "When" section is true. Otherwise go to the next file.

</steps>
