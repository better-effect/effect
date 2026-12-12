# Old supervisor memory

Rules that the old supervisor gave itself and that no file under `ai-sdlc/` holds.

Source: the private memory of the old supervisor, the Grok memory folder `~/.grok/memory-v2/workspaces/effect-97f97bdc/topics/`. The owner paused that supervisor for good on 12 Dec 2026. Each line below is one rule from that memory, with repeats merged. The memory held 71 topic files. The rest of it is about old sessions, old worktrees and closed items, and it is not listed here. Facts tied to one open issue or PR were already on those issues.

Question: which of these rules go into a knowledge or setup file, and which are dropped?

## Tracker and gh

- When a script reads gh output on the owner's Mac, set `NO_COLOR=1`, `CLICOLOR=0`, `GH_FORCE_TTY=0` and `GH_PAGER=cat` first. Without them gh puts color codes inside JSON and the parser fails.
- A GraphQL lookup of an issue by number returns null when the number is a pull request. Look the number up as a pull request.
- A `gh pr list` call that asks for commits, files and authors together can pass the GraphQL node limit. Ask for fewer fields.
- A GraphQL filter with several labels matches any of them, not all. To select by stage and priority, run `gh issue list` with one `--label` flag for each label.
- The merge state `BLOCKED` can hide a branch that is behind main. Run `git merge-base --is-ancestor origin/main <head>` to find out.
- The T3 GitHub integration can answer 403 ("Resource not accessible by integration") on comments, reviews and issue-body edits. Use `gh` instead.
- Give `gh issue edit` a file path with `--body-file`. Never pass `--body-file -` for standard input.
- The T3 issue list tool returned nothing for stage labels. Read the tracker with `gh issue list`.

## Git and worktrees

- When the branch `issue-<n>` is already checked out in another worktree, add a new detached worktree at a new path. Do not check out the branch twice.
- In a linked worktree, `MERGE_HEAD` is in the main clone under `.git/worktrees/<name>/`, not in `<worktree>/.git`.
- Do not abort or reset an unfinished merge in a worktree. The staged paths are the merge. Resolve the conflicts and commit.
- Remove a worktree only when it has no uncommitted change and no unpushed commit. Never force the removal. Never delete a branch that holds unpushed commits.
- A worktree that links `node_modules` by symlink breaks `pnpm install`. Run `pnpm install --offline --ignore-scripts --frozen-lockfile` instead. Then link the `dist` folders from the main clone, only for packages whose source equals `origin/main`.

## Gates

- The local script `check-tests-frozen.ts` with `--committed` fails after a merge of main that changes frozen paths, even when the commits of the PR are clean. The CI check `frozen-tests` decides. It runs `check-pr-frozen.ts` from the tip of the base branch.
- `tools:boundaries` once failed with `ERR_MODULE_NOT_FOUND` for the kernel `dist` while the kernel was still building. Run it again after the kernel build ends.
- On the owner's Mac, the real-oxfmt cases of `cli:test` (`upgrade-format-after-repair` and `upgrade-format-polish-failrun`) time out under load after about 60 seconds. Judge those two by CI.
- The reader `redFilesOf` in `red-scope-plan.ts` ends a PLAN READY red-files block at the first `-->`. A line that opens with `<!-- red-files -->` gives an empty list. Write one exact path per line, with no leading dash.
- Do not edit a PLAN READY comment after an approving verdict. Its update time must stay at or before the verdict. Post a new PLAN READY and ask for a new plan review.
- Feature files under `ai-plans/bdd` are outside the default RED scope. They are allowed only when the plan names them.

## Reviews and claims

- A GitHub CI failure caused by the planned RED tests is expected. It does not block the review of that RED head.
- A pending CI run, or the merge state `BLOCKED` with green CI, is no reason to stop a code review. Frozen-test noise on unrelated paths is no reason to release a review claim without a verdict.
- Treat a GREEN READY as code review work even when the issue label still says green.
- Do not retake a plan review or a test review until a newer PLAN READY or RED READY exists. Do not post a second verdict on a SHA that you already reviewed.
- A claim ref that stays after a RELEASED comment still blocks a retake. Ask the worker that wrote it to delete it. Do not take over a claim while its writer still runs background tasks.

## Sessions

- Give every `t3_thread_send` call its own `clientRequestId`.
- A call of `task_status` on a finished child marks the child as delivered.
- `t3_thread_read` fails with `thread_not_found` for an id that starts with `mcp:launch:`. Use the plain `mcp:` id. For a delegated child, URL-encode the colons in the thread id.
- `t3_thread_list` returns about 100 threads on the first page. Set `includeSubagents` to see delegated workers. Filter by status to find live workers.
- A file payload for the T3 `use_tool` call must have the shape `{ tool_name, tool_input }`. A file that holds only the inner arguments fails.
- A worker turn that ends after 40 to 80 seconds and holds no claim picked no work. An empty T3 pull request list does not mean there is no work. Scan the tracker by stage.
