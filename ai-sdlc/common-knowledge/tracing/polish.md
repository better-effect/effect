# Polish

- The <fact>tracker.markers:polish</fact> marker on the polish issue keeps the state. Nothing else does. Read the markers of the polish issue with <action>tracker:list-comment-authors</action>: it reads every page. A call without `--paginate` reads only the oldest 30 comments, and an old marker looks like the newest. Find the notes with <action>tracker:list-new-traces</action>, from the `until` time of the newest marker. When a REST read is refused with HTTP 403, use <action>tracker:list-comment-authors-graphql</action> and <action>tracker:list-new-traces-graphql</action>.
- Two polish runs can work at the same time, and a push hook can run for more than 10 minutes, so the check before the push comes too late. Claim the polish issue before you read a trace: read its newest <fact>tracker.markers:claim</fact> and <fact>tracker.markers:released</fact> markers. A claim with `stage=polish` and a lease in the future means another polish run works: end the run. Otherwise post your claim marker with `stage=polish`, beat it as `ai-sdlc/responsibilities/work/keep-your-claim-alive.md` says, and post a <fact>tracker.markers:released</fact> marker after your <fact>tracker.markers:polish</fact> marker. The worker id is `polish`, the lease is one hour, and the release reason is `handoff`: the person who merges the process PR takes the work.
- Before the push, fetch the branch of the process PR and read the newest <fact>tracker.markers:polish</fact> marker again. When a newer marker came, merge its push, drop each of your fixes that it made, and drop each trace older than its `until`. Other sessions can push to the branch with no marker, for example a merge of main. Merge every new commit of the branch before your push. When the push is refused with `cannot lock ref`, fetch and merge again, then push.
- When five fixes are chosen and more gaps remain, each remaining gap is `watch`. The next run takes them first.
- A trace can name a gap that the open process PR already fixes: the run read main, which does not hold the fix yet. Its kind is `dropped`, with "fixed in PR #<n>, not on main yet". It is not `watch`.
- A cause in code or tools is not a process fix. File an issue for it. Give it the <fact>tracker.labels:priority-p2</fact> label and no stage label (<fact>tracker.labels:backlog</fact>). The sweep takes it in.
- When the polish issue has <fact>limits:log-rotation</fact> comments, rotate it as `ai-sdlc/common-knowledge/tracker/tracking-issues.md` says.
- The polish issue is the open issue with the label `kind:process-polish` and the title "docs(process): polish the process from the trace notes". A task issue can have the same label, for example #3359: it is not the polish issue. Two runs had to choose by the title (#3070, 14 Dec).
- When no polish issue is open, file one like the newest closed one: label `kind:process-polish`, the same title, and a body that names the earlier issue and its PR.
- The branch of a new process PR is `docs/polish-<YYYY-MM-DD>-<HHMM>` (UTC), in a worktree under `.worktrees/`. A new worktree has no pre-push hook. Run <action>build:install</action> and <action>build:install-hooks</action> in it before the first push. A link to the `node_modules` of the main clone makes the hook's install fail.
- The branch of the open process PR can be checked out in the worktree of an earlier polish run. A checkout of the same branch in a second worktree is refused. Use that worktree when no process runs in it and it holds no uncommitted change. Otherwise work on a detached HEAD at the remote branch, and push with <action>vcs:push-detached-to</action>. An idle worktree of an earlier polish run that has the hook and the installed packages saves the install. When the branch of the open process PR is checked out in another worktree, a second checkout of it is refused. Make a detached worktree on the remote branch with <action>vcs:add-worktree-detached</action>, commit there, and push with <action>vcs:push-detached-to</action>.
- When the process PR of the newest <fact>tracker.markers:polish</fact> marker closed with no merge, its fixes never reached main. Cherry-pick its commits into the open process PR, or into the new one, as its first commits. Name them in your marker as `dropped` with "re-landed from closed PR #<n>". They do not count against the five fixes (#3070).
- A merge of main into the branch of the process PR in an older worktree can bring new packages. The pre-commit hook lints the merged files, and without their install it reports type errors in files outside `ai-sdlc/`. Run <action>build:install</action> in the worktree before you commit the merge.
- When the process PR merged and the polish issue is still open, open a new process PR for the same issue. File a new polish issue only when no polish issue is open.
- One open process PR at a time. A person's merge approves the fixes.
- The polish issue never gets a stage label or a priority label. Workers do not pick it. When it has one, remove it.

<setup>

- `ai-sdlc/setup/build.md`
- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/setup/vcs.md`

</setup>
