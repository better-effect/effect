# Critical and non-critical findings

Only a critical finding blocks approval:

1. a correctness bug in behaviour the change adds or touches.
2. security: secrets, permissions, untrusted input, supply chain.
3. failing CI or tests, or a weakened gate. A new comment that `ai-sdlc/common-knowledge/code/` does not allow, or a new feature file, weakens the gate against comments and feature files, until its lint rule lands. A planned RED case that passes on main and has no `[regression]` in its name is one: red review rejects it (Q86) (#3059).
4. an acceptance criterion not met. A new public export without its doc page and runnable sample (in the same PR or a linked issue), or a broken sample, is one.
5. a `[decision]` finding: a finding that a decision must settle. `ai-sdlc/responsibilities/any-stage/request-changes.md` says what to do with it: file a model decision, or ask a person when models never decide it. No other file lists more about it (#318, 15 Dec).

Everything else is non-critical: style, naming nits, refactors, edge-case hardening no acceptance criterion asks for, docs wording, test polish, performance ideas. The reviewer files ONE follow-up issue that lists them (`ai-sdlc/common-knowledge/questions/follow-up-work.md`: scope labels, no stage, linked from the PR and the issue), marks each `[follow-up #<n>]` in the verdict (when an open follow-up issue of an earlier round of the same item exists, add the new lines to it as a comment and file none: #2025 round 4 added to #2848, 14 Dec), and gives `APPROVED` when no critical finding is left. This holds under `CHANGES_REQUESTED` too: a non-critical finding goes into the follow-up issue, also when the planner answers a critical finding in the same round. Do not fold it into the How of a critical finding. A plan review of #3390 had to guess (14 Dec). The approved work then goes on by the normal rows ("write the plan verdict" or "write the plan verdict", "write the test verdict", "approve code" or a removed step).
