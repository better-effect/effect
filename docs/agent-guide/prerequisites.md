# Prerequisites — one-time set-up

Everything here is done once, not per run. `docs/process.md` describes the running process and assumes this is done. `docs/agent-guide/start-here.md` says how to start the team after it is.

## Done

| #   | Item                                                                                                                                                                                                                                                                                                                                                                                                                                       | State                                             |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- |
| S-1 | The process labels; the current list, with meaning, setter and remover, is in `docs/process.md`, section "Labels and state" (Q110 migration: #814)                                                                                                                                                                                                                                                                                         | created 1 Dec 2026                                |
| S-8 | The team pages the supervisor keeps current: owner queue #730, supervisor log #731 (`kind:tracking`; the old status issue #534 closes with the Q110 migration)                                                                                                                                                                                                                                                                             | #534 created 1 Dec 2026; #730, #731 on 2 Dec 2026 |
| S-9 | Gate inputs `ai-plans/bdd` and `ai-plans/rows` tracked in git                                                                                                                                                                                                                                                                                                                                                                              | merged in #533                                    |
| S-3 | The merge queue on `main`: the `merge_group` workflow `.github/workflows/merge-queue.yml` (job `CI`, the full `pnpm check`), merged in #1378; the queue itself on ruleset 28487230 (squash, `ALLGREEN`, up to 5 entries per group). The ruleset requires resolved review threads and conflict-free PRs, has no up-to-date-with-main rule and no required status checks yet, so the queue does not wait for the group `CI` result until S-4 | merged and enabled 4 Dec 2026                     |

Repository settings found on 1 Dec 2026: only squash merging is allowed, auto-merge is allowed, head branches are deleted after merge. The process is written for that: a merge squashes the PR into one commit on `main`, and the RED and GREEN commits stay visible in the PR.

## Per machine (every person who runs sessions)

1. **GitHub CLI.** `gh auth status` is green for an account with write access to `better-effect/effect`.
2. **Toolchain.** Node 24 or newer, pnpm 12.6.0, the repository cloned.
3. **Clean-room reference**, once per checkout (it is upstream code and is never committed):

   ```sh
   git clone --filter=blob:none https://github.com/Effect-TS/effect.git ai-plans/upstream/effect-src
   git -C ai-plans/upstream/effect-src checkout 584c9e090c744210543fae05d03ef1082a0f5489
   ```

4. **Do not create** a `CLAUDE.local.md` or an `AGENTS.override.md`: they replace or hide the shared rules.

## Connect T3 Code to the outside (the owner, once)

T3 Code runs the Claude, Codex and Gemini sessions. Your supervisor, or you from VS Code, a terminal or a phone, drives it over T3's MCP server. This is T3's own flow (`docs/user/outside-agents.md` in the pingdotgg/t3code repository, read 1 Dec 2026); T3 is early software, so check that file again if a step differs.

1. **Enable access in T3 Code.** Press `Cmd+K` and run "Use T3 Code in another app (MCP)", or open Settings → Sharing & access. Copy the endpoint from Settings → Environments → Copy MCP URL. It looks like `https://<environment-address>/mcp`. OAuth needs `https://` or `localhost`; a plain `http://` LAN or Tailscale address cannot sign in. Cloud assistants (Claude in the browser or on the phone, ChatGPT) also need **T3 Connect** switched on for the environment.
2. **Connect Claude Code** (the VS Code extension uses the same configuration):

   ```sh
   claude mcp add --transport http t3 https://<environment-address>/mcp
   claude mcp login t3          # add --no-browser on a machine without a browser
   ```

   Codex, if you want it to drive T3 too:

   ```sh
   codex mcp add t3 --url https://<environment-address>/mcp
   codex mcp login t3
   ```

3. **Approve the sign-in** on the page that opens, with your T3 Connect account, an authorised browser, or a one-time pairing code (Settings → Sharing & access, or `t3 auth pairing create`).
4. **Choose Full access** for the supervisor. Read-only cannot launch threads. "Supervised" can launch, message and stop threads. Workflow runs and the approval-skipping modes need Full access. Sign-ins last 30 days; revoke them in Settings → Sharing & access.
5. **Phone.** T3 has its own iOS and Android app that controls the agents on your machine. To drive T3 from the Claude app instead, add the endpoint as a custom connector with OAuth, after T3 Connect is on. The T3 doc does not describe the phone flow, so treat that route as untried.
6. **Check it.** In a new Claude Code session ask: "list my T3 threads". It should call `t3_thread_list`.

What an outside driver can and cannot do:

- It can: `t3_thread_launch`, `t3_thread_wait`, `t3_thread_read`, `t3_thread_list` (with `allProjects: true` across projects).
- It cannot use `delegate_task`, `create_threads` and the other tools that exist only for agents running inside T3. A supervisor that runs outside T3 starts workers with `t3_thread_launch`; one that runs inside a T3 thread uses `delegate_task`. `docs/agent-guide/runbooks/supervisor.md` covers both.
- The T3 docs do not list the parameters of `t3_thread_launch`. The supervisor reads the tool's own schema for project, provider, model, worktree and prompt before its first launch.

## Still to do (each is its own issue)

Order matters. A required check that never reports blocks every merge, so the workflow comes before the rule that requires it. Do not make a check required before its workflow reports on `merge_group` (S-3 is done; S-4 follows).

| #   | Item                                                                                                                                                                                                                                                                                                                                  | Fallback until then                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| S-2 | CI workflow on `pull_request`: `nx affected` over the gate targets with `--base=origin/main`, a step that fetches the clean-room reference at its pinned commit, plus a `frozen-tests` job that reads `RED-SHA` from the PR body                                                                                                      | the code reviewer runs the preflight itself before its verdict                       |
| S-4 | Required status checks on the `main` ruleset (28487230, which has none yet): `CI` (the `merge_group` job from S-3), then `frozen-tests` and `review/verdict` on merge groups (#1374), plus PR required and no force push. It is the owner's settings change. Until `CI` is required the queue does not wait for the group `CI` result | the code reviewer's preflight and the PR checks before the verdict; the runbooks     |
| S-5 | A Claude Code `PreToolUse` hook that refuses edits to frozen paths in a GREEN session (reuse `isFrozenPath` from `tools/scripts/check-tests-frozen.ts`)                                                                                                                                                                               | the CI and preflight checks catch the edit afterwards                                |
| S-6 | Hot-spot files (lint catalogue, migration guide, `llms-migration.txt`) become one fragment file per entry, assembled by a build script and never committed                                                                                                                                                                            | on a conflict, merge main into the branch; never resolve by dropping the other entry |
| S-7 | Releases with release-please (deferred). It needs a personal access token as a repository secret, because pull requests opened with the default workflow token do not start CI                                                                                                                                                        | no releases; versions stay 0.1.0                                                     |
