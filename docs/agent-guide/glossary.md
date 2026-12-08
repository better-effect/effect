# Glossary

The words that `docs/process.md`, `AGENTS.md` and the runbooks use for the team's work. Each entry says what the word means. The runbooks say how to do it.

## Work and its stages

- **Issue:** one concern, closed by one pull request. The GitHub issues of this repository are the only work queue.
- **Epic:** an issue that groups other issues, as sub-issues or as a checklist.
- **Stage:** the step an issue is in: plan, plan review, RED, RED review, GREEN, code review, merge. A `stage:*` label shows it. The role of that stage acts next.
- **Plan:** the description in the issue body of what to change: the files, the tests and the acceptance criteria. The test writer and the implementer follow it without guessing.
- **RED:** the test-driven-development step that writes failing tests for an issue, before any implementation. Its role is the test writer, and its review role is the test reviewer.
- **GREEN:** the test-driven-development step that writes the implementation until those tests pass. Its role is the implementer.
- **Frozen tests:** the tests the test reviewer approved. From that point the implementer may not change them. Only the test writer repairs a frozen test.
- **Pickable:** an issue that a role may take now: it is in that role's stage, nobody is working on it, it does not wait on the owner, and nothing it depends on is still open.
- **Priority:** P0 (most urgent) to P3 (parked). Every role takes work in the same order: issues with an open PR first, then by priority, then by dependency order, then the oldest.

## Working on an issue

- **Claim:** a worker's lock on one issue in one stage. Two workers never work on the same issue in the same stage.
- **Lease:** the time a claim stays valid. The worker extends it while it works. When it expires, the supervisor frees the claim and another worker can take the issue.
- **Worker:** one running session that has taken a role. Each worker has its own id.
- **Subagent:** a helper session that a worker starts. It has no id and works under its parent's claim.
- **Handoff:** the comment a worker posts when its stage is done, and the label change that gives the issue to the next role.
- **Marker:** a fixed word at the start of a comment that tells the team what happened, for example that a plan is ready, that tests are ready, or that a worker released its claim. The runbooks list the exact markers.

## Review

- **Verdict:** a reviewer's decision on a plan, the tests or the code: approved, or changes requested.
- **Critical finding:** a problem that blocks approval. Other findings go to a follow-up issue and do not block.
- **Decision finding:** a finding that only the owner can settle. It becomes an owner question.
- **Round:** one review of one version. From round 3 a reviewer raises only what is still unfixed or newly broken.
- **Other vendor:** a reviewer always runs on a model from a different company than the author's model.

## When something blocks

- **Owner question:** a question to the owner, posted when a worker cannot continue without a decision. The issue waits (`wait:owner`) until the owner answers.
- **Dispute:** the implementer's objection that a frozen test is wrong. The test writer either repairs the test or explains why it is right.
- **Plan gap:** the implementer's report that the change needs a file the plan does not list. The plan goes back to the planner.
- **Sent back:** a review or a failed check returns the issue to the stage that must fix it.

## Merging

- **Merge-ready:** a PR that has an approval on its latest commit, passes every check, has no conflict with `main`, and has no open review thread or unanswered comment.
- **Merge queue:** GitHub's queue on `main`. It runs the full check on each queued PR, then merges it or ejects it.
- **Ejected:** removed from the merge queue because the full check failed. The issue goes back to the implementer.
- **Owner-merge exception:** a kind of PR that only the owner may merge. The code reviewer prepares it and the owner queues it.
- **Process PR:** a PR that changes the process documents. Only one is open at a time.

## Staffing

- **Role:** one job with one runbook: owner, owner desk, provisioner, supervisor, watchdog, sync, planner, plan reviewer, test writer (RED), test reviewer, implementer (GREEN), code reviewer.
- **Runbook:** the step-by-step instructions for one role, in `docs/agent-guide/runbooks/`.
- **Slot:** one continuous session on one model that a team member offers to the team. The provisioner decides which roles run in it.
- **Session:** one running model conversation in a slot. It holds one role or several, and has one worker id.
- **Model tier:** the top tier is the strongest reasoning models available: Opus, and `gpt-6-luna` at reasoning effort `high` for review (the only GPT model, #1843). The recommended tier is strong coding models at a lower cost, and the default for most roles: Sonnet and DeepSeek. Luna is a GPT model and is good for tests and code review.
- **Vendor:** the company that makes a model. A reviewer and the author of the work it reviews never share one.
- **Bottleneck:** the stage with the most pickable work per worker. The provisioner moves idle capacity there.
- **FLEX:** while planning is the bottleneck, an idle test writer or implementer plans until its own stage has work again.
