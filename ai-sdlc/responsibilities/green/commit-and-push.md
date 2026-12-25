# Commit and ask for the push

<when>

- All spec cases pass, and no stub or old shape is left.

</when>

<do>

- Make no commit and stage nothing. Run no version control command. Send `change` with `base` and a `message` in the message form for an implementation. The director stages every changed file of the worktree and commits it. The PR size gate reads only commits, so send all the work in `change` before the push.
- When the commit hook of the director refuses the change: its follow-up names each finding. Edit the files that your scope allows, and send `change` again with the new head as `base`. When the fix needs a file that the plan does not list, or the plan asks for what the hook refuses, report a plan gap with the output of the hook, as `ai-sdlc/responsibilities/any-stage/report-a-plan-gap.md` says.
- Add the effect `push` to the result. When the change ends your work, the `change`, the `push` and the hand-off go in one result. Add the `push` also when this run sent no new change, for example when the head is a merge of main that the tracker made. The runner runs the gates on the head, then pushes (`ai-sdlc/common-knowledge/team-tools/work-order.md`). Run no gate yourself.
- When a gate fails, the runner sends a follow-up. It names the gate, and an input file holds the log. Fix the cause in the files, send `change` again with the new head as `base`, and write the result file again with the same effects. When the gate is the PR size gate, the plan must split the work: report a plan gap.
- When the log shows a failed spec that your change does not touch: ask for a run of that spec on main with a `run-tests` request and the `base` `origin/main`, and read the report. When it fails there too, do `ai-sdlc/common-knowledge/gates/a-gate-fails-only-in-files-that-match-origin-main.md`. When it passes there, your branch breaks it: fix it.

</do>

<do-not>

- Do not use a forbidden action of version control.
- Do not make a new commit when an adopted PR already does what the plan says.
- Do not skip a hook.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/green/mark-the-pr-ready.md`, or `ai-sdlc/responsibilities/green/open-the-pr-without-tests.md` when no PR exists.
- The hook or the PR size gate refuses, and the fix is a plan gap: `ai-sdlc/responsibilities/any-stage/report-a-plan-gap.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/commit-messages.md`
- `ai-sdlc/common-knowledge/commands/forbidden-vcs-actions.md`
- `ai-sdlc/common-knowledge/gates/a-gate-fails-only-in-files-that-match-origin-main.md`
- `ai-sdlc/common-knowledge/gates/before-every-push.md`

</knowledge>
