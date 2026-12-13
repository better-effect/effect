# Spec files

- The path: `packages/<pkg>/test/<module>.spec.ts`.
- One case: `it('[B-id] …')`. The id is a row of `docs/specs/behaviour-ledger-all.jsonl`.
- A spec with no ledger rows (a tool, a gate, CI or docs): one short upper-case prefix for the spec and a number, `it('[CS-01] …')`. Search the spec files for `[<prefix>-` first. Take a prefix that no other spec uses.
- A reference in the title or the ledger row: `@upstream:<file>:<line>` or `@D-xx`.
- A case that passes before the implementation has `[regression]` in its name.
