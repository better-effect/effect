# Labels

- `backlog`: It has no stage label, and its history holds no stage marker. This is no label of the tracker: add no label for it.
- `decide`: `stage:decide`. Only a decision issue has it.
- `approval`: `stage:approval`. An agreed model decision waits for a person. No work waits for it.
- `plan`: `stage:plan`.
- `plan-review`: `stage:plan-review`.
- `red`: `stage:red`.
- `red-review`: `stage:red-review`.
- `green`: `stage:green`.
- `code-review`: `stage:code-review`.
- `merge`: `stage:merge`.
- `waiting-on-a-person`: `wait:owner`.
- `priority-hotfix`: `priority:hotfix`. It ranks above P0.
- `priority-p0`: `priority:P0`.
- `priority-p1`: `priority:P1`.
- `priority-p2`: `priority:P2`. A new issue gets it.
- `priority-p3`: `priority:P3`.
- `epic`: `epic`.
- `epic-name`: `epic:<name>`. It names one standing epic. The names are in `ai-sdlc/repository/knowledge/places/key-issues.md`. An epic that outgrows the limit of 100 sub-issues continues in a second issue with the same label.
- `kind-decision`: `kind:decision`.
- `kind-tracking`: `kind:tracking`.
- `kind-process-polish`: `kind:process-polish`.
- `decided-by-models`: `decided-by:models`.
- `picked-by`: `picked-by:<vendor>`. One label for the vendor of each pick.
- `system-change`: `system-change`.
- `scope`: `scope:<area>`.
- `sweep-log`: `kind:sweep-log`. One open issue holds the sweep notes.
- `question-queue`: `kind:question-queue`. One open issue holds the question queue.
- `swap`: To change the state, swap the stage label in one command: <action>tracker:swap-state-label</action>. Then read the labels back: the issue holds one stage label, the new one. A remove of a label that is not there does nothing, so remove the old stage label that is there.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
