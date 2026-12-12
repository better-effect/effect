# General

- The issue is the only home of a question (`ai-sdlc/responsibilities/any-stage/ask-a-question.md`, `ai-sdlc/responsibilities/any-stage/file-a-decision-question.md` for a review `[decision]` finding). A `QUESTION` comment holds, in this order:

  ```
  QUESTION
  Blocks: <what cannot continue>
  Rules checked: <rule ids>. None decides this because <reason>.
  Gate failure: merged origin/main <sha>, failure persists
  Options (ranked by AI legibility first, DL-235):
    A <…>
      AI: <one line: can an agent reading only the types, error name, lint message and doc page pick the right action?>
    B <…>
      AI: <…>
  Recommendation: <option and why>
  5W1H: <of the change you propose>
  ```

  The `Rules checked` line is required in every `QUESTION` (DL-461). The `Gate failure` line is required in a question about a gate failure (DL-445). Leave it out in other questions.

- A person works through `gh issue list -R $R --label wait:owner` with his Claude chat; #730 is a view of the same list. His chat writes each decision to Drive (D1 `DL-<n>` where it is a decision). A person desk posts the `ANSWER` and removes `wait:owner` (a removed step, a removed step). The next sync brings the Drive change into the repo.
- Every person decision is its own `kind:decision` issue (Q106), linked from the issue that asked it and from the `ANSWER`.
