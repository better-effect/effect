# Labels

- `backlog`: Backlog. It has no stage label.
- `decide`: Decide. `stage:decide`. Only a decision issue has it.
- `approval`: Approval. `stage:approval`. An agreed model decision waits for a person. No work waits for it.
- `plan`: Plan. `stage:plan`.
- `plan-review`: Plan review. `stage:plan-review`.
- `red`: Red. `stage:red`.
- `red-review`: Red review. `stage:red-review`.
- `green`: Green. `stage:green`.
- `code-review`: Code review. `stage:code-review`.
- `merge`: Merge. `stage:merge`.
- `waiting-on-a-person`: Waiting on a person. `wait:owner`.
- `priority`: Priority. `priority:hotfix`, then `priority:P0` to `priority:P3`. A new issue gets `priority:P2`.
- `kind`: Kind. `epic`, `kind:decision`, `kind:tracking`, `kind:process-polish`.
- `decided-by-models`: Decided by models. `decided-by:models`. The vendor of a pick: `picked-by:<vendor>`.
- `other`: Other. `system-change`, `scope:*`.
- `swap`: To change the state, swap the stage label in one command: <action>tracker:swap-state-label</action>.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
