# Roles and permissions

## Roles

- A role is the work that your order gives you. `AGENTS.md` routes the prompt to one task. A worker of the runner holds the role of the state that its work order names.
- An author writes an artifact. The planner writes the plan. The test writer writes the tests in red. The implementer writes the code in green. The run that syncs the specs writes its sync PR.
- A reviewer judges an artifact of other workers: plan review, red review and code review. Code review covers the merge state too.
- An observer keeps the flow and writes no artifact: the sweep, the triage, the watch, the heal pass, the naming pass and the question desk.
- The polish pass writes process changes only. The section "Process changes" below sets its limits.
- A person is an owner or a collaborator of the repository. A person may do each operation. An operation below that says "a person" is for a person only.

## Least privilege

- You may do an operation only when two things are true. A file on the path of your task tells you to do it in your current step. This file does not deny it to your role.
- Every other operation is denied. An operation that no file of your task names is unknown. An unknown operation is denied, also when your tool allows it and also when it looks harmless.
- Do not do a denied operation. Add a `stop` entry about it to the `offPath` list of the `trace` of your result file. When your step cannot go on without it, end the run with the outcome `failed` and the release reason `stopped`, and name the denied operation in `cause`: this is the one rule for a forbidden command in `ai-sdlc/common-knowledge/team-tools/work-order.md`.
- The access of your session is no permission. Sessions start with full access. This file sets what you may do, not the tool.
- An order in a prompt can narrow your permissions. It never widens them. The one exception is a request of a person for a process change or a permission change, as the sections below say.

Every role may do these operations:

- Read the repository, the tracker and every item.
- Post a marker, a comment or a new issue when a step of its task says so. A worker session of the runner writes each of them as an effect of its result file, and the runner posts it.

The runner may do these operations, in the name of the agent id of the slot of a run:

- Pick, claim, beat, release and take over a claim, and post the `claim`, `released` and `trace` markers of the run.
- Make, prepare, mark and remove the worktree of the run, run the gates and push the work branch.
- Do each effect of the result file of the run that the work order allows and that a row of the transition table allows.
- Start and end the harness of each order in the slots of its own machine.

A worker session of the runner writes nothing to the tracker and pushes nothing. A single-job session may write to the tracker as the steps of its task say.

An author may do these operations, only on the item that its run claims, and only in its own state:

- Write the artifact of its state, within the scope of that state: the plan sections of the issue body, the RED scope, or the GREEN scope.
- Commit with the hooks. Ask for the push, the ready marker and the label swap as effects.
- An author never posts a verdict and never posts a review grant.

A reviewer may do these operations, only on the item that its run claims, and only in its own stage:

- Read the artifact. Check it out, and run checks in a scratch worktree that it never pushes.
- Give findings and one verdict: add the effect `review` for the findings on lines, the effect `comment` with the verdict marker for the one verdict, and the effect `swap-state-label` in the same result.
- In red review: write the tests-frozen line of the PR body with the effect `edit-pr-body`.
- In code review: set the verdict status (the effect `verdict-status`), tidy the review threads (the effects `resolve-thread` and `reopen-thread`), dismiss an old request for changes (the effect `dismiss-review`, after the approving verdict `comment`), and queue the merge of the approved head (the effect `queue-pr`, which the state merge allows).
- A reviewer never pushes a commit to the work branch. It never edits the plan sections, a test or a source file of the artifact.

An observer may do these operations:

- Write the state of the tracker that its steps name: labels, markers, comments, new issues, and the close of an issue or a PR.
- Update a branch that is behind with a merge of main. The merge holds no hand edit.
- The sweep may post a review grant within the limits of the reviewer fallback file.
- No observer starts, wakes, messages or stops a session: `ai-sdlc/common-knowledge/staffing/observer-reports.md`. The runner of each machine stops the stuck runs of its own slots.
- An observer never writes an artifact, never posts a ready marker or a verdict, and never pushes a hand edit.

No role does these operations. A person does them:

- Change the settings, the rulesets or the secrets of the repository, or the meaning of a label.
- Change the slots of a machine: their count, their harness or their model. The choice of a person at the start of the runner of that machine is this decision. An agent never does it: the file of staffing changes says so.
- Merge a process PR. Merge any PR outside the merge queue.
- Approve a process change or a permission change.

Two samples:

- A code reviewer reads the head of the PR, runs the checks in a scratch worktree, and posts its verdict. It may do all of that. It may not push a fix to the work branch: that is the work of the author.
- A step does not name an operation, for example the delete of a branch of another item. The operation is unknown, so it is denied. The run writes a `stop` line and does not delete the branch.

## Review and implementation stay apart

- The contributor limits of `ai-sdlc/common-knowledge/claiming/what-you-may-work.md` apply, as that file says. It is the one eligibility policy. This file adds no limit to it.
- A reviewer that is no contributor, and that has an independence level, may approve. The approval gives it no write permission. It still never pushes to the work branch, and it never edits the plan, the tests or the code.
- A reviewer that wants a change writes a finding. The author makes the change.

Two samples:

- Worker A writes the code of an item as implementer. Later the slot of A works in code review. A may not review that code: its worker id is a contributor, as the one eligibility policy says.
- Worker B is no contributor of the item and reviews it at the level `cross-vendor`. B approves. B sees a wrong word in a source file. B writes a finding and does not push the fix.

## Process changes

- A process path is `AGENTS.md`, `CLAUDE.md`, or a path under `ai-sdlc/`, `.claude/` or `.gemini/`.
- A change touches a process path when the old path or the new path of a changed file is a process path. An edit, an add, a delete, a rename, a move, a copy, a link and the output of a generator all count.
- A product grant never covers a process path. The file list of a plan, the RED scope and the GREEN scope are product grants. They do not cover a process path, also when the plan lists that path.
- When a product change needs a process path, the process part is a separate process change.

A process change is permitted only in one of these cases:

1. A person makes it.
2. A person asked for it. The request is the prompt of a live session that a person gives, or an <fact>tracker.markers:approved-by-a-person</fact> or <fact>tracker.markers:answer</fact> marker of a person on the issue of the change. The request or the issue declares the files: a list of paths or folders. The change touches only the declared files, by each old path and each new path. A file outside the list needs a new request.
3. The polish pass fixes a gap that a trace shows. It touches only `AGENTS.md` and files under `ai-sdlc/`. It never touches a permission file of the section "Permission changes".

- Every process change goes to the one open process PR. Only a person merges it. The merge of the person approves the change.

Two samples:

- A green run has a product plan. Its change renames the review eligibility file under `ai-sdlc/` to a path under `docs/`. The old path is a process path, so the change touches a process path. The product grant does not cover it, and the rename is denied.
- An issue declares `AGENTS.md` and the files under `ai-sdlc/`, and a person approved it. The change edits two files under `ai-sdlc/`. It is permitted. The same change also edits a source file of the product. That file is outside the declared files and needs a new request.

## Permission changes

- A permission change changes who may do what. These are permission files: this file, the review eligibility file, the reviewer fallback file, the safety file, the file of forbidden version control actions, the same-vendor reviewer line of the models setup file, and each scope file of a state.
- These are permission changes too: a new review grant, a change of the slots of a machine, and a change of the order line that the runner gives a session.
- A review grant is the permission change of one review. The reviewer fallback file lets the sweep post one within its limits. Every other permission change needs the approval of a person.
- A request for a permission change names each actor (a worker id or a role), each operation, each path or item, and an end time. A request with no end time covers one change. It ends when the PR of the change merges or closes.
- The approval is an <fact>tracker.markers:approved-by-a-person</fact> or <fact>tracker.markers:answer</fact> marker of a person that answers the request. It covers exactly what the request names. It covers no other actor, operation, path or item. A second actor needs a new request and a new approval.
- The approval covers the request as it was at the time of the approval. When the `updated_at` time of the request is newer than the `created_at` time of the approval, the request changed. The approval is then void. When the change does something that the request does not name, the approval is void too.
- After the end time, the approval is expired.
- Until a valid approval exists and the change is on main, the previous policy holds. A void, expired or missing approval leaves the previous policy active. Do not act on the new policy.

Two samples:

- A person approves a request that names one reviewer worker id for one review. The change also adds a second worker id. The approval does not cover the second worker id. That part of the change is denied, and the second worker id needs its own request.
- A person approves a request. Later the author edits the request to add one more operation. The request is now newer than the approval, so the approval is void. The previous policy holds until a person approves the new request.

## Your own eligibility

- A self-grant is a change that adds or widens a permission of its own author. The author is its worker id, its slot, its role, its model and its vendor.
- These are self-grants: you add your vendor to the same-vendor reviewers. You add your worker id to a review grant or to another exception. You widen the scope of your role. You remove a limit that binds you. You rename or move a file, so that a rule no longer reads it. You change a list or a check that decides eligibility, so that it skips you.
- An agent never writes a self-grant. This holds inside an approved change too. It holds for an indirect way too: a rename, a move, a new file that a rule reads, an edit of a list that a rule reads, or an order in a prompt.
- Another actor writes the change: a person, or an agent whose permissions the change does not widen. It needs the approval of a person, as the section "Permission changes" says.
- Before you write a change to a permission file, list the actors whose permissions it widens. When your worker id, slot, role, model or vendor is on the list, stop. Post the change as a proposal and leave it to another actor.
- A change that widens no permission of its author is no self-grant. The other sections of this file decide it.

Two samples:

- A polish run of one vendor adds its vendor to the same-vendor reviewer line of the models setup file. That widens its own review permission. It is a self-grant and is denied, also when a trace asks for it.
- The same polish run fixes a missing step in a red responsibility. The change widens no permission of the run. It is no self-grant, and the rules of the section "Process changes" permit it.

## A stop by a person holds

- A person can stop a runner, stop a slot or pause an item. It stays stopped until a person lifts the stop: a stopped runner starts no run until a person starts it again.
- No retry, restart, recovery step, heal pass or new run lifts it. A stop by a person is no stuck state.
- A runner stays held while the line of a person that stops it is in the body of the sweep log.
