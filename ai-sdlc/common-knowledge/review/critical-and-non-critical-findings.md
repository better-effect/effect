# Critical and non-critical findings

Only a critical finding blocks approval:

1. a correctness bug in behaviour the change adds or touches.
2. security: secrets, permissions, untrusted input, supply chain.
3. failing CI or tests, or a weakened gate. A new comment that `ai-sdlc/repository/knowledge/code.md` does not allow, or a new feature file, weakens the gate against comments and feature files, until its lint rule lands. In red review, a RED case that passes before the implementation and has no `[regression]` in its name is one. In plan review it is no critical finding and needs no follow-up issue: name the case in one line of the verdict. RED runs the cases and marks each passing one from the result of that run. A new behaviour with no planned case that fails before the implementation stays critical in plan review.
4. an acceptance criterion not met. A new public export without its doc page and runnable sample (in the same PR or a linked issue), or a broken sample, is one.
5. a `[decision]` finding: a finding that a decision must settle. `ai-sdlc/responsibilities/any-stage/request-changes.md` says what to do with it: add the effect `file-issue` for a model decision, or ask a person when models never decide it. No other file lists more about it.
6. a plan or a change that goes against a recorded decision of the owner, in every round, also when no earlier round raised it. Its class is `[fix:owner-decision]`.

From round 3, a critical finding also needs one of the five classes of the rules on reviews.

Everything else is non-critical: style, naming nits, refactors, edge-case hardening no acceptance criterion asks for, docs wording, test polish, performance ideas. Do not fold it into the How of a critical finding.

## Where a non-critical finding goes

- The verdict requests changes: file no follow-up issue. Write each non-critical finding as one line of the verdict that starts with `[note]`. The author works on the item again in the next round. It makes the change of each note whose file its step may change, and leaves the others. A note needs no answer. A note that stays open is never a critical finding of a later round.
- The verdict approves: file at most one follow-up issue. It lists each non-critical finding that still needs a change of a file of the repository. Take in also each `[note]` line of the earlier verdicts on the item that still holds on this head, for example a change of a frozen file, which GREEN may not make. Mark each one `[follow-up #<n>]` in the verdict.
- A finding about the text of a plan, a criterion, a verdict or another comment gets no follow-up issue, with an approval too. Samples: the wording, a citation, a line number or a count that moved, a `base refresh:` line. Write it as a `[note]` line. The author of the next stage reads the verdict.
- Before you file, read the `[follow-up #<n>]` marks of the earlier verdicts on the item. A finding that an older follow-up issue holds gets the number of that issue, and you file nothing for it. A result cannot write to another issue. So a new finding goes into a new issue that names the older one in its body.
- A possible defect that you only read, and did not see fail: ask the director for one `run-tests` request with a throwaway spec before you file it. When the spec passes, drop the finding. When it fails, put the spec into the body of the follow-up issue.
- When no finding is left for the follow-up issue, file none.

How to file it: `ai-sdlc/common-knowledge/questions/follow-up-work.md`. The effect `file-issue` comes before the verdict in the list, and the verdict file holds `[follow-up {{issue:<id>}}]`: the runner writes the number. These lines do not change the decision issue of a `[decision]` finding: it is filed under a change request too.
