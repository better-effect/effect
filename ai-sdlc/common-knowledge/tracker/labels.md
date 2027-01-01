# Labels

The table in `ai-sdlc/repository/config/labels.md` lists the labels, their writers and their paths. Run `pnpm contribute --labels` to report drift. Run `pnpm contribute --sync-labels` to create missing labels and update the listed definitions. Both commands name unknown labels and leave them for migration. An unknown label or remaining difference gives a nonzero exit.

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
- `epic-name`: `epic:<name>`. It names one standing epic. The names are in `ai-sdlc/repository/knowledge/sources.md`. An epic that outgrows the limit of 100 sub-issues continues in a second issue with the same label.
- `kind-decision`: `kind:decision`.
- `kind-tracking`: `kind:tracking`.
- `kind-process-polish`: `kind:process-polish`.
- `decided-by-models`: `decided-by:models`.
- `picked-by`: `picked-by:<vendor>`. One label for the vendor of each pick. It bars no worker.
- `system-change`: `system-change`.
- `scope`: `scope:<area>`.
- `sweep-log`: `kind:sweep-log`. One open issue holds the sweep notes.
- `question-queue`: `kind:question-queue`. One open issue holds the question queue.
- `swap`: To change the state, add the effect `swap-state-label` with the `from` and `to` labels and the row of the transition table. The runner swaps the stage label in one command and reads the labels back: the issue holds one stage label, the new one. Then the runner sets the same stage label on the open PR of the issue. It removes each other stage label from that PR. It keeps each other label of the PR. A failed copy to the PR does not undo the swap.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
