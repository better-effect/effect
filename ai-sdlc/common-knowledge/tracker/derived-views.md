# Derived views

- A derived view is a copy of a fact: the stage label, the assignee, the tests-frozen line of the PR body, the verdict status, the gate results section, a "Depends on" line. `ai-sdlc/common-knowledge/tracker/authorities.md` names the authority of each.
- Rebuild a derived view only from its authority. Never rebuild it from another copy.
- A rebuild has three steps:
  1. Read the authority, and compute the value that the view must hold.
  2. Compare that value with the view as it is now.
  3. The difference is the repair: add what is missing, and remove what the authority does not give.
- A rebuild touches only the views of the list. It never adds, removes or changes a label of another kind, such as a priority, `kind:` or `scope:` label, or a label that the list does not name.
- A rebuild is idempotent. A second rebuild after the repair finds no difference, and it changes nothing.
- When the authority gives no value, the rebuild proposes no repair for that view. Precedence rule 4 of `ai-sdlc/common-knowledge/tracker/precedence-on-conflict.md` holds.

Sample:

- The newest stage marker of an issue is a test verdict that approves the commit of the newest <fact>tracker.markers:tests-ready</fact> marker. So the stage is green. Someone removes the green label and adds an unrelated label. The rebuild computes the stage labels `stage:green`, finds none on the issue, and proposes one repair: add `stage:green`. It does not remove the unrelated label. After the repair, a second rebuild finds no difference.
