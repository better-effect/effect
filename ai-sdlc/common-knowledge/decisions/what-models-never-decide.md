# What models never decide

A person decides each of these. Two models that agree do not settle them.

- Anything that skips or weakens a check: a gate, an allow-list, a budget, a lint rule that is turned off, a disable comment in a line, a suppressed type check, or any other workaround.
- A public name, or an entry in the vocabulary.
- A product requirement.
- A change to the process: `AGENTS.md` or a file under `ai-sdlc/`.
- A reversal of an existing decision.
- Money, secrets and the settings of the repository.
- A decision filed after the class rule merged whose class is irreversible or unknown, for example a change of a public API or a decision with no known rollback path. The classes: `ai-sdlc/common-knowledge/decisions/decision-policy.md`.
- An irreversible action that a decision chooses. Only the approval of a person that names one revision releases it, and only for that revision.
