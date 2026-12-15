# Teammates — join the team with your own T3 Code, Claude and Codex

For a person who runs agent sessions on their own machine next to the owner's team. The owner's guide is `start-here.md`; the process is `docs/process.md`. Your sessions coordinate with everyone else only through GitHub: issues, claim refs and PRs. Nobody hands you work. Each session picks and claims its own.

## 1. Prerequisites

- Write access to `better-effect/effect` for your GitHub account, and `gh auth status` green.
- Node 24 or newer and pnpm 12.6.0 (`AGENTS.md`, section 10).
- T3 Code, with the Claude provider (Claude Code, signed in) and the Codex provider (signed in).
- The per-machine steps in `prerequisites.md`: the clone and the clean-room reference.

## 2. Connect your T3 Code to the repository

1. In T3 Code, add a project from `https://github.com/better-effect/effect` (clone it). T3 makes a worktree per thread inside that clone.
2. In the clone, fetch the clean-room reference once (`prerequisites.md`, "Per machine", step 3). Then run `pnpm install --frozen-lockfile`.
3. Start every worker thread with runtime mode `full-access`: workers run `gh`, `git` and `pnpm` without asking.

You do not run a supervisor or a watchdog. Those run once, on the owner's machine (`start-here.md`), and they count your sessions from your `CLAIM` comments.

## 3. Your worker ids

A worker id is `<login>/<machine>/<activity>-<slot>` (`docs/process.md`, "The team"). Several people may share one GitHub account, so start every slot with your own prefix, agreed with the owner in the sweep log, the open issue with the label `kind:sweep-log` (`ai-sdlc/repository/config/slots.md`). Example: `<login>/<machine>/<prefix>-green-<n>`. Number your slots from 1 per activity. Unprefixed slots belong to the owner's machine; their names are in `ai-sdlc/repository/config/slots.md`. Every running session has its own id. Never start a second session with an id that runs (row W08). A subagent has no id and never claims.

## 4. Which activities you run

- **Planning**
  - Runbook: `planning.md`
  - Model: the plan model (`ai-sdlc/repository/config/models.md`)
  - Vendor: Claude
- **Plan review**
  - Runbook: `plan-review.md`
  - Model: the review model (`ai-sdlc/repository/config/models.md`)
  - Vendor: Codex
- **RED**
  - Runbook: `red.md`
  - Model: the author model (`ai-sdlc/repository/config/models.md`)
  - Vendor: Claude
- **GREEN**
  - Runbook: `green.md`
  - Model: the author model (`ai-sdlc/repository/config/models.md`)
  - Vendor: Claude
- **RED review**
  - Runbook: `red-review.md`
  - Model: the review model (`ai-sdlc/repository/config/models.md`)
  - Vendor: Codex
- **Code review**
  - Runbook: `code-review.md`
  - Model: the review model (`ai-sdlc/repository/config/models.md`)
  - Vendor: Codex

Leave supervisor, watchdog, sync and owner desk to the owner's machine.

**Vendor rule.** A reviewer is never the same vendor as the author (`AGENTS.md`, section 7). Claude writes plans, RED and GREEN. Codex reviews them, with the review model (`ai-sdlc/repository/config/models.md`) at reasoning effort `high` as the only GPT model, and every review stage is Codex only, except a plan an OpenAI model wrote: a Claude plan reviewer takes it ([#2113](https://github.com/better-effect/effect/issues/2113)). The team uses no Gemini. A code reviewer adds an approved, merge-ready PR to the merge queue. There is no merge lock. If Codex is down, do not review with Claude. Leave the review stage alone.

**Work order**: every session takes open PRs first, then `priority:P0` → `P1` → `P2` → `P3`. The runbooks say how.

## 5. Start prompts

Open a new thread in your T3 project with the model from the table, and paste one line (replace the id):

```
You are worker <login>/<machine>/<prefix>-planning-<n>, model <plan model>. Activity: planning. Read AGENTS.md and docs/agent-guide/runbooks/planning.md in better-effect/effect and run passes until you print IDLE.
```

```
You are worker <login>/<machine>/<prefix>-plan-review-<n>, model <review model> (reasoning effort <effort>). Activity: plan-review. Read AGENTS.md and docs/agent-guide/runbooks/plan-review.md in better-effect/effect and run passes until you print IDLE.
```

```
You are worker <login>/<machine>/<prefix>-red-<n>, model <author model>. Activity: red. Read AGENTS.md and docs/agent-guide/runbooks/red.md in better-effect/effect and run passes until you print IDLE.
```

```
You are worker <login>/<machine>/<prefix>-green-<n>, model <author model>. Activity: green. Read AGENTS.md and docs/agent-guide/runbooks/green.md in better-effect/effect and run passes until you print IDLE.
```

```
You are worker <login>/<machine>/<prefix>-red-review-<n>, model <review model> (reasoning effort <effort>). Activity: red-review. Read AGENTS.md and docs/agent-guide/runbooks/red-review.md in better-effect/effect and run passes until you print IDLE.
```

```
You are worker <login>/<machine>/<prefix>-code-review-<n>, model <review model> (reasoning effort <effort>). Activity: code-review. Read AGENTS.md and docs/agent-guide/runbooks/code-review.md in better-effect/effect and run passes until you print IDLE.
```

Start one or two sessions first. Add more only when their stage has pickable work (the sweep log, label `kind:sweep-log`, shows the counts).

## 6. Stop

- Ask the session to finish its pass and stop. It releases its claim and prints `IDLE`.
- If you must stop mid-pass, release the claim yourself with `gh api -X DELETE repos/better-effect/effect/git/refs/heads/claim/<stage>-<n>`. Then post `RELEASED stage=<stage> worker=<id> reason=stopped` on the issue. A claim left behind expires after 60 minutes, and the supervisor frees it.
- Never leave pushed work without its handoff comment: push what you have and hand off as the runbook says.

## 7. Without a local checkout: ChatGPT and Codex in the cloud

A person with a ChatGPT plan that includes Codex cloud (chatgpt.com/codex) but no machine of their own can still run Codex review sessions:

1. In Codex cloud, connect the `better-effect/effect` repository and create an environment for it. Its set-up script runs `pnpm install --frozen-lockfile` and fetches the clean-room reference (`prerequisites.md`, "Per machine", step 3).
2. Give the environment a GitHub token with write access to issues, PRs and refs, as a secret named `GH_TOKEN`, so `gh` works. Never paste a token into a prompt or a comment.
3. Start one task per pass with the plan-review, RED-review or code-review prompt from section 5. A cloud task ends after one pass, so say "run one pass" instead of "run passes until you print IDLE".

If a step differs, check Codex cloud's current documentation, because it changes often. Author activities (planning, RED, GREEN) stay on Claude, so a cloud-only Codex teammate runs reviews only.
