# Setup: version control

- Version control is Git.
- The shell is zsh. Do not name a shell variable `path`: in zsh it is the array form of `PATH`, so a loop such as `for path in …` replaces the command search path, and the next command fails with `command not found`. Use another name, for example `wt`.

<actions>

- `fetch`: `git fetch --prune origin` It also drops the remote-tracking ref of each branch that the remote deleted. Merge a fetched branch by its remote name, `origin/<branch>`, never by `FETCH_HEAD`: each worktree has its own `FETCH_HEAD`, and the next fetch overwrites it.
- `fetch-pr-head`: `git fetch origin pull/<pr>/head` It fetches each commit of the head of PR <pr>, also a commit that a push to the branch removed later.
- `stand-on-main`: `git fetch --prune origin && git checkout --detach origin/main`
- `read-main-sha`: `git rev-parse origin/main` Run `fetch` first.
- `holds-newest-main`: `git fetch -q origin main && git merge-base --is-ancestor origin/main HEAD` Exit code 0: `HEAD` holds the newest main. Exit code 1: it does not.
- `main-sha-at`: `git rev-list -1 --before=<ISO time> origin/main` It prints the sha that main had at that time.
- `changed-since`: `git diff --name-only <base sha> origin/main -- <path> <path>` It prints each listed path that changed on main since the base sha. No output: none changed.
- `files-changed-on-branch`: `git diff --name-only origin/main...origin/issue-<n>` Run `fetch` first. It prints each file that the branch changes against the point where it left main.
- `merge-base`: `git merge-base origin/main HEAD` When it prints nothing, or a merge or `list-merge-conflicts` stops with `refusing to merge unrelated histories`, the clone is shallow: run `deepen-history` and run the action again.
- `deepen-history`: `git fetch --deepen=400 origin main <branch>` It fetches older commits of main and of the branch, so that the two histories meet. Check it first with `git rev-parse --is-shallow-repository`: `true` means a shallow clone.
- `merge-main`: `git merge origin/main`
- `foreign-commits-not-main`: `git fetch origin main <branch> && git rev-list --no-merges HEAD..origin/<branch> --not origin/main` It prints each commit of the remote branch that is not yours, not on main, and not a merge. An empty output says that the new commits of the remote branch only merge main.
- `take-main-side`: `git checkout --theirs -- <paths> && git add <paths>` Run it during a merge of main into your branch. In that merge, `--theirs` is the side of main and `--ours` is the side of your branch.
- `merge-main-no-commit`: `git merge --no-commit --no-ff origin/main` Run it in a scratch worktree. It merges main into the tree and the index and makes no commit. With a conflict it stops with the conflict markers in the files.
- `list-merge-conflicts`: `git merge-tree --write-tree --name-only origin/main origin/issue-<n>` Run `fetch` first. It changes no file. Exit code 0: no conflict. Exit code 1: the lines after the first line and before the first empty line are the conflicting files, relative to the current folder.
- `main-clone-root`: `dirname "$(git rev-parse --path-format=absolute --git-common-dir)"` It prints the root of the main clone, also from inside a linked worktree.
- `add-worktree-detached`: `git worktree add --detach .worktrees/<name> origin/<branch>`
- `add-worktree-at-commit`: `git worktree add --detach .worktrees/<name> <commit>`
- `revert-green-source`: `git rev-list --no-merges <first GREEN commit>~1..HEAD --not origin/main | git revert --no-commit --stdin; git checkout HEAD -- ':(glob)**/test/**'` Run it in a detached scratch worktree on the head of the branch. It takes out only the changes of the branch's own commits, so the merges of main stay in the tree, and it keeps the spec files of the head. It commits nothing. Then run `git diff --name-only HEAD -- ':(glob)**/*.spec.ts'`: it must print nothing. Each spec file that it prints differs from the head: take it from the head with `take-files-from`, or remove it with `git rm -q -f <path>` when the head does not hold it. Then run the check again. A conflict can stay in a generated file: copy that file from main (`take-files-from`). A conflict stops the revert before the older commits: resolve each conflicted file, add it, and run `revert-green-source-continue`. In a conflicted source file, keep the side of the revert (`--theirs` during a revert) in each conflicted hunk: it is the code before the GREEN commit, with its stub. Keep the other hunks of the file as they are. After the revert, the type check of the project must pass on the tree; a failure there means that a change of main was lost, so take that part from the head. Do not run `git revert --continue`: it commits the stopped revert. A diff from the first GREEN commit to the head also reverses the merges of main.
- `revert-green-source-continue`: `T=$(git rev-parse --git-path sequencer/todo); tail -n +2 "$T" | cut -d' ' -f2 > <scratch file>; git revert --quit; git revert --no-commit --stdin < <scratch file>; git checkout HEAD -- ':(glob)**/test/**'` It reverts the commits that the stopped revert did not reach, and commits nothing. When it stops again, resolve and run it again. Then do the spec check of `revert-green-source`.
- `list-own-commits`: `git fetch origin main issue-<n> && git log --reverse --no-merges --format='%h %s' origin/main..origin/issue-<n>` It prints each commit of the branch that is not on main and not a merge, oldest first, with its subject.
- `take-files-from`: `git checkout <commit> -- <paths>` Run it in the worktree. It copies the files of that commit into the worktree and the index.
- `commit-merge`: `git commit --no-edit` It commits a merge after you resolved its conflicts, with the message that the merge wrote. A commit without `--no-edit` opens an editor, and a headless run fails.
- `fast-forward`: `git merge --ff-only origin/<branch>` Run it in the worktree.
- `read-remote-head`: `git ls-remote origin refs/heads/issue-<n>` It prints the commit of the remote branch. No output: the branch is not on the remote.
- `push-detached`: `git push origin HEAD:refs/heads/issue-<n>` The full ref name is necessary for the first push: with `HEAD:issue-<n>` and no branch on the remote yet, the push fails with "You must fully qualify the ref".
- `push-detached-to`: `git push origin HEAD:refs/heads/<branch>` It pushes a detached worktree to a branch that is not `issue-<n>`, for example the branch of a process PR.
- `push-branch`: `git push origin issue-<n>` The runner pushes with the hook switched off, after its gates, and then reads the remote head.
- `push-without-hook`: `git push --no-verify origin issue-<n>` The runner pushes after its gates, and the gates replace the hook. A worker never pushes.
- `read-attribute`: `git check-attr linguist-generated -- <path>`
- `read-generator-attribute`: `git check-attr generator gate -- <path>` It prints the `generator=` and the `gate=` value of the path, or `unspecified`.
- `diff-without-whitespace`: `git diff -w`
- `diff-moved`: `git diff --color-moved`
- `stash`: `git stash` Forbidden.
- `reset`: `git reset` Forbidden, also with a path. To take one file out of the index, use `unstage`.
- `unstage`: `git restore --staged -- <path>` It changes only the index entry of the path. The file keeps its changes.
- `apply-throwaway-green`: `git diff <RED-SHA> <GREEN head> -- . ':!<frozen test paths>' | git apply -3` It applies the GREEN change to the work tree without a commit. `-3` stages the clean hunks and leaves conflict marks in the rest.
- `discard-uncommitted`: `git reset --hard HEAD` It drops every uncommitted change of the worktree. Run it only in your own worktree, after the measure.
- `amend`: `git commit --amend` Forbidden.
- `stage-all`: `git add -A` Forbidden.
- `commit-without-hooks`: `git commit -n` Forbidden. So are `HUSKY=0` and `--no-verify`, except the push of the runner after its gates.
- `file-at-commit`: `git fetch origin <full sha>`, then `git cat-file -e <full sha>:<path>`. Run the fetch first, on its own. Exit 0: the file exists at that commit. The fetch fails: it is a failed read of its class, not a missing file. The fetch succeeds and the check fails: the file does not exist at that commit.
- `text-at-commit`: `git fetch origin <full sha>`, then `git show <full sha>:<path> | grep -q -F -- "<text>"`. Run the fetch first, on its own. Exit 0: the file holds the text at that commit. The fetch fails: it is a failed read of its class. The fetch succeeds and the check fails: the file does not hold the text at that commit.

</actions>
