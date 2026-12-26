# Findings

- A finding names the file and the line.
- A finding carries a proposed fix. A finding without a fix is not valid.
- Only a critical finding blocks approval.
- Where a finding that is not critical goes: `ai-sdlc/common-knowledge/review/critical-and-non-critical-findings.md`.
- When you find one form of an input that fails, check the sibling forms of the same function in the same round. Samples: the other parent nodes, the other type forms, the other of two paired branches, the empty and the repeated value. Put all of them into one throwaway spec and ask for one `run-tests` request. Report every form that fails in one finding, and list the forms that passed. Propose one fix for the whole decision, not one more special case.
- Mark each code fix that you propose with `ran` or `not run`. For a fix with `not run`, give the failing input and the expected result, and leave the code to the author.
- Before a finding asks for a name, a doc block, a comment or a deleted line, read the gate results of the head for that line. Do not ask for a form that a gate refuses.
- A finding is part of a verdict. A plain comment that is not a verdict holds no finding: the author does not answer it. The next reviewer can check what it says, and makes a finding of it only in an own verdict.
