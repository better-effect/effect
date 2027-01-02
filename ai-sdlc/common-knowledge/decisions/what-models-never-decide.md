# What models never decide

A person decides each of these. Two models that agree do not settle them.

- `secret-or-money`: A secret, a token, a payment or money, or a setting of the repository.
- `outside-the-repo`: A destructive or irreversible action outside the repository: publish or release a version, delete a branch, an issue or data, rewrite the history of a shared branch, send a message outside the repository. Only the approval of a person that names one revision releases it, and only for that revision.
- `license-or-legal`: A license or a legal choice.
- `process-rules`: A change to the process: `AGENTS.md`, a file under `ai-sdlc/` or a file under `ze-factory/jobs/<job>/docs/`.
- `weakens-a-check`: Anything that skips or weakens a check: a gate, an allow-list, a budget, a lint rule that is turned off, a disable comment in a line, a suppressed type check, or any other workaround.
- `reverses-a-person`: A reversal of a decision that a person made.
- `person-acts`: No choice is open, and a person must act. Samples: a permission, a lost commit, a push by another author.

Each other decision goes to the model decision quorum. The owner reviews it later: `ai-sdlc/common-knowledge/decisions/model-decisions.md`.

A question to a person names its line: `Never: <id>`.
