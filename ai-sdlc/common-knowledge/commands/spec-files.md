# Spec files

- The path: `packages/<pkg>/test/<module>.spec.ts`.
- One case: `it('[B-id] …')`. The id is a row of `docs/specs/behaviour-ledger-all.jsonl`.
- A test id names one case. Two cases never have the same id, in one spec file or in two. Report a duplicate id in red review as a finding (#3165).
- A spec with no ledger rows (a tool, a gate, CI or docs): one short upper-case prefix for the spec and a number, `it('[CS-01] …')`. Search the spec files for `[<prefix>-` first. Take a prefix that no other spec uses. To add a case to a spec that has a prefix, search all spec files for `[<prefix>-`, also when another spec uses the same prefix, and take the number after the highest.
- A case for a decision with no ledger row takes a prefix id, as the line above says, and names the decision in its title, for example `[KS-03] … @DL-<n>`. A decision id such as `[DL-<n>]` is no test id: each case of that decision would have the same id. A case that the item does not change keeps its name, also when its id is a decision id (#2776).
- A reference in the title or the ledger row: `@upstream:<file>:<line>` or `@D-xx`.
- A case that passes before the implementation has `[regression]` in its name. The tag is for a case that the item adds or changes. A case that the item does not change keeps its name, also in a spec file that RED edits, for example for an import only. A plan of #2269 had to guess this (14 Dec). The tag follows the result on the stub tree of the current round. A case with the tag that fails on the stub, for example one from an earlier RED round that calls stubbed code, is no regression case: RED removes the tag when it changes the case or proves the failure, and red review reports a tag that stays (#3165).
