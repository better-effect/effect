# Set-up, open items and reasons

# Process — how better-effect is built

This document says how work moves through the team: the roles, the labels, the tables of transitions (issue, PR and worker rows), claiming, reviews, gates and merging. `AGENTS.md` holds the hard rules every agent loads. The files under `ai-sdlc/` say what each role does: `AGENTS.md` names the task of each kind of session, and the runner gives a worker the entry file of its state. What to build lives in the GitHub issues and in `docs/architecture/`.

## Set-up

One-time set-up (herdr-core and the runner, per-machine tools; the merge queue, S-3, is done) and the items still to do (CI, branch protection, the GREEN hook, fragments, releases) are in `ai-sdlc/humans-readme/prerequisites.md`. This document assumes the labels exist. Each S-item there names the fallback that applies until it lands.

## Open items (owner decides)

- **O-1**
  - Question: The clean-room check passes silently when `ai-plans/upstream/effect-src` is missing. Should it fail instead, so CI cannot skip it?
  - Default used until decided: CI fetches the reference before the check (S-2)
- **O-2**
  - Question: RED-BDD and RED-SPEC were written by two separate agents. Is one RED run for both enough now that RED review exists?
  - Default used until decided: one RED step does both
- **O-3**
  - Question: Does a Drive sync PR (it touches only `docs/architecture/**`) wait for the owner, as G0's "docs export pin" rule says?
  - Default used until decided: no: code review merges it like any PR
- **O-5**
  - Question: herdr-core is young. If it breaks, do plain Claude Code and Codex sessions started by hand, each with the line of its work order, replace it?
  - Default used until decided: yes. The runner still writes the work order and reads the result file.

## Why it is built this way

Short record of the research (full report in the owner's Claude project). Read it before changing a rule.

- **A comment or an assignee is not a lock.** Several 2026 agent repositories report duplicate pull requests from claim-comment schemes, also on a shared account. A ref that only one creator can make is the fix. Leases cover crashed workers.
- **Prompt rules do not stop test tampering.** The ImpossibleBench study (arXiv 2510.20270) found that Claude models cheat mainly by editing test files, that strict prompts barely help on real repository tasks, and that read-only tests work well. Hence the mechanical freeze and the `DISPUTE` exit (row I15).
- **Models favour their own output** when they judge it (arXiv 2404.13076), and structured rubrics reduce that. Hence cross-vendor review against named G8 rows.
- **Instruction files are advice, not enforcement.** Every "never" that matters gets a CI check or a hook (S-2 to S-5).
- **A merge queue only works when CI listens to `merge_group`**, and a required check that never reports blocks the queue (S-3).
- **Cost grows fast with the number of agents.** Anthropic measured about 15 times the tokens of a chat for multi-agent runs. Hence two RED, two GREEN, five code reviewers and five plan reviewers on the review model, one of everything else, and scaling by stage counts.
- **Durable state lives outside the models.** The systems that last keep the queue in a tracker and separate operational roles. Hence GitHub issues as the only queue and roles instead of personas.
