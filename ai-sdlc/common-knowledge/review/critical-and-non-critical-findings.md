# Critical and non-critical findings

. Only a critical finding blocks approval:
  1. a correctness bug in behaviour the change adds or touches.
  2. security: secrets, permissions, untrusted input, supply chain.
  3. failing CI or tests, or a weakened gate. A new comment that `ai-sdlc/common-knowledge/code/` does not allow, or a new feature file, weakens the DL-216 gate, until its lint rule lands.
  4. an acceptance criterion not met. A new public export without its doc page and runnable sample (in the same PR or a linked issue), or a broken sample, is one.
  5. a `[decision]` finding (list below, `ai-sdlc/responsibilities/any-stage/file-a-decision-question.md` or `ai-sdlc/responsibilities/any-stage/escalate-to-a-person.md`).

  Everything else is non-critical: style, naming nits, refactors, edge-case hardening no acceptance criterion asks for, docs wording, test polish, performance ideas. The reviewer files ONE follow-up issue that lists them (`ai-sdlc/common-knowledge/questions/follow-up-work.md`: scope labels, no stage, linked from the PR and the issue), marks each `[follow-up #<n>]` in the verdict, and gives `APPROVED` when no critical finding is left. The approved work then goes on by the normal rows (`ai-sdlc/responsibilities/plan-review/write-the-plan-verdict.md` or `ai-sdlc/responsibilities/plan-review/write-the-plan-verdict.md`, `ai-sdlc/responsibilities/red-review/write-the-test-verdict.md`, `ai-sdlc/responsibilities/code-review/approve-code.md` or a removed step).
