# General

Every session is continuous: it works, waits for work, and works again. A session holds one role or several. Roles with a scheduled check run that check inside their session on a fixed interval. The provisioner assigns roles to the slots the team offers.

- **Other vendor:** A reviewer runs on a model from another vendor than the author of the work it reviews. When none is available, use the fallback of `ai-sdlc/common-knowledge/review/reviews-and-verdicts.md` (DL-459).
- **Allowed models:** start and wake only the models that the setup file allows. This holds for subagents too.
- **Two agents:** The test writer and the implementer of one issue are different agents.
- **Combining roles:** One session may hold several roles only if none of them reviews work that another of them writes.
- **Model tier:** Architecture planning and plan review run on a top-tier model. Code review runs on a top-tier model or on a model recommended for review. The other roles run on a recommended-tier model or above. The setup file says which models are in which tier.
- **Scheduled check:** The sweep checks every 5 minutes. The watchdog checks every 30 minutes. The naming pass runs every 15 minutes. The provisioner checks when slots change and when a stage stays the bottleneck.
- **Agent id:** Each session has one agent id: `<login>/<machine>/<roles>-<slot>`. A subagent has no id and works under its parent's claim.

While slots are limited, the provisioner assigns every slot to getting open PRs merged: code review and the merge queue, conflicts, red CI, and the RED, GREEN and plan steps of issues with an open PR. No slot plans or plan-reviews an issue without an open PR until the open PRs are merged or a person says otherwise. Two kinds of issue stay pickable during this pause: every `priority:P0` issue, and every issue that an open PR waits on through a `Depends on` line. Pickable rule 4 does not change.

Review staffing: the setup file names the standing sessions for code review and for plan review, and their model. The code review sessions take code review and merge, then RED review, and no plan review or planning. While PR review or plan review is pickable, all standing review sessions run, with dogfood (#855 and its `Depends on` chain) and #1747 plans first.

A brief is one line: the agent id, the model, the roles, and "read AGENTS.md".

<setup>

- `ai-sdlc/setup/models.md`
- `ai-sdlc/setup/sessions.md`

</setup>
