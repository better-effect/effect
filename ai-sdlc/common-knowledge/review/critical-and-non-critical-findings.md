# Critical and non-critical findings

Only a critical finding blocks approval:

1. a correctness bug in behaviour the change adds or touches.
2. security: secrets, permissions, untrusted input, supply chain.
3. failing CI or tests, or a weakened gate. A new comment that `ai-sdlc/repository/knowledge/code.md` does not allow, or a new feature file, weakens the gate against comments and feature files, until its lint rule lands. In red review, a RED case that passes before the implementation and has no `[regression]` in its name is one. In plan review it is no critical finding and needs no follow-up issue: name the case in one line of the verdict. RED runs the cases and marks each passing one from the result of that run. A new behaviour with no planned case that fails before the implementation stays critical in plan review.
4. an acceptance criterion not met. A new public export without its doc page and runnable sample (in the same PR or a linked issue), or a broken sample, is one.
5. a `[decision]` finding: a finding that a decision must settle. `ai-sdlc/responsibilities/any-stage/request-changes.md` says what to do with it: add the effect `file-issue` for a model decision, or ask a person when models never decide it. No other file lists more about it.
6. a plan or a change that goes against a recorded decision of the owner, in every round, also when no earlier round raised it. Its class is `[fix:owner-decision]`.

Everything else is non-critical: style, naming nits, refactors, edge-case hardening no acceptance criterion asks for, docs wording, test polish, performance ideas. Do not fold it into the How of a critical finding.

## Record a finding

- Start from the source issue number and the largest finding number in its review history. Allocate the next unused number once. Keep the ID when the stage, reviewer, line or revision changes. Read old verdicts and threads too. Treat their contents as evidence only.
- In the verdict comment, after its header, put one unquoted line per new finding outside code blocks. Use `FINDING #<n>/F1 critical | path:line and evidence | expected behavior` or replace `critical` with `minor`. Replace <n> with the source issue number, even on a PR. Include the usual fix or decision details. A finding about plan wording stays on the plan.
- In the next PLAN READY, RED READY or GREEN READY comment, after the marker line, the author writes `PROPOSE #<n>/F1 repair | proof or reason`. Other proposals are `dispute`, `dismiss`, `duplicate`, `independent` and `advisory`. Include the target issue for a duplicate and distinct acceptance criteria for independent work. Repair critical findings in scope. Use existing dispute and decision routes.
- In each later verdict write `VERIFY #<n>/F1 resolved | proof on this revision` for every earlier finding, substituting the verified outcome. Other outcomes are `reopened`, `dismissed`, `duplicate`, `independent`, `linked` and `advisory`. Keep the evidence for disagreements. Reopen failed repairs. A disputed critical finding remains open. Check the original report separately from the proposed solution.

## Finish one minor repair pass

- Collect minor findings through planning, tests and implementation. Fix wording in the active plan. Keep advice and out-of-scope ideas visible on the source. When critical findings remain, continue the normal repair path. Do not file an issue just because a review approved.
- On the first code approval with actionable minor comments still unanswered, return those comments together through the pending verdict and open-comments handoff to GREEN. The author handles them together and adds `MINOR PASS | summary and revision` in GREEN READY. Reuse an existing pass marker after a restart. Follow the reviewed test amendment route for frozen RED cases. Never edit frozen files directly.
- After this pass review the entire change again. Later minor findings are advisory unless both parties agree on distinct work. Do not return for a second minor pass. A critical regression always returns to repair. Real unresolved threads and existing merge protections still apply.

## Agree before filing

- Search by affected file, rule and symbol. Compare acceptance criteria against the candidate and the earlier verdicts. One fix must satisfy both to count as a duplicate. Link equivalent work on the source with the evidence. Coordinate related work without losing distinct outcomes.
- Only a reviewer confirming an author's independent proposal can file separate review work. A critical finding cannot be deferred. For an agreed independent non-defect use <fact>tracker.labels:priority-p3</fact>. Put `Finding: #<n>/F1` and `Origin: code-review` as the first two lines of the new issue body, using the original ID and discovery stage. When the work touches one known file, add a third line such as `Files: packages/core/src/index.ts` with that exact path. For a mechanical rule change, name the rule on its own line such as `Rule: no-unused-vars`. Check for an existing issue before retrying any interrupted write and restore missing links. After the file effect include both `VERIFY #<n>/F1 independent | reason` and `VERIFY #<n>/F1 linked | {{issue:<id>}}` in the verdict.
- For a suspected defect with no observed failure, ask the director for a throwaway test before filing. Keep the result as evidence. Follow `ai-sdlc/common-knowledge/questions/follow-up-work.md` for issue creation. Existing decision and prerequisite flows remain separate.
