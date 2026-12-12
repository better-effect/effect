# Labels

- Backlog: no stage label.
- Decide: `stage:decide`. Only a decision issue has it.
- Approval: `stage:approval`. An agreed model decision waits for a person. No work waits for it.
- Plan: `stage:plan`.
- Plan review: `stage:plan-review`.
- Red: `stage:red`.
- Red review: `stage:red-review`.
- Green: `stage:green`.
- Code review: `stage:code-review`.
- Merge: `stage:merge`.
- Waiting on a person: `wait:owner`.
- Priority: `priority:hotfix`, then `priority:P0` to `priority:P3`. A new issue gets `priority:P2`.
- Kind: `epic`, `kind:decision`, `kind:tracking`, `kind:process-polish`.
- Decided by models: `decided-by:models`. The vendor of a pick: `picked-by:<vendor>`.
- Other: `system-change`, `scope:*`.
- To change the state, swap the stage label in one command: <action>tracker:swap-state-label</action>.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
