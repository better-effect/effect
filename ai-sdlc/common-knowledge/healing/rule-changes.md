# Rules for a change of the process

A rule is one sentence of a process file that tells the reader what to do, what not to do, or a fact that the reader needs to act. A change of the process adds, changes or removes a rule.

## Before the replay tool exists

- No tool replays a fixture yet. A Track 2 issue builds it. Until that tool is on main, these sections do not apply: "Evidence that a fresh checkout reproduces", "A regression case comes before the change", and the fixture lines of "Rules link to their incidents". A rule that cites an incident with no fixture is then no defect.
- Until then, a change of an instruction puts its evidence in the PR body: the class of each finding, and the trace notes or the comments that show the incident. When the change has a measurable target, state it as the section "Success criteria are set before the run" says.
- Until then, the verdict of that section does not apply. A candidate has no runs before it is merged, so no sample can reach a minimum. The person who merges judges the evidence.
- The other sections apply now.

## Rules and history

- A process file states the rule. It holds no history.
- History is any sentence that tells what happened: a date, a time, a count of runs, an agent or a run that did a thing, a past-tense story, "since #n".
- The test: remove the sentence. When a reader of the file still acts in the same way in each case, the sentence is history.
- A rule can keep one source reference: the issue number of each incident that it prevents, in brackets after the rule, for example `(#3058)` or `(#358, #678)`. The reference has no date and no story.
- The story of an incident goes to two places. The first is the `story` field of the incident fixture. The second is the PR body of the change that adds the rule. It never goes into a process file.
- A sample. A file says: "Do not wrap the pick in a timeout: the host has no timeout command, and the wrapped run exits 127 (#3058, 14 Dec)." The rule is "Do not wrap the pick in a timeout", and the fact that the reader needs is "the wrapped run exits 127". The date is history. The file keeps "Do not wrap the pick in a timeout. The wrapped run exits 127 (#3058)." The fixture of #3058 keeps the story.
- When you remove history from a file, compare the file before and after for one complete task. Read the task, and each file that it links, in order. Each rule of the old text must be in the new text, with its source reference. A rule that only the history sentence stated is a rule: write it as a rule, then remove the history.
- History that a change removes is not lost. The commit keeps the old text.

## Workarounds belong in the adapter

- The adapter of a tool is the command of its action in a setup file, together with the tool code that the command runs.
- A workaround for a fault of a tool goes into the adapter. Examples: a quote that keeps a list intact, a variable that the tool must read from its environment, a retry after a transport fault, a second form of the command after the first fails.
- A process file outside the adapter holds no shell guidance. It does not say how the shell splits words, how to quote a value or which variable to export.
- The budgets and the recoveries of the failure classes are policy, not shell guidance. They stay in the failure files and in the limits file.
- A process file names the action, the values that the action takes, and the documented results of the action. For each documented result, it names the next step.
- A value goes to the action in the form that the process file shows. The adapter passes it to the tool intact. A list such as `<state>,<state>` reaches the tool as one list. When the tool gets a different value, the fault is in the adapter. Fix the adapter, not the process file.
- Each action documents its results for a fault of the transport: the exit, the line that it prints, and whether a retry can help. A simulated transport fault must give that documented result. The process file then needs no shell guidance for it.
- Until the fix of the adapter is merged, the workaround is in the action line of the setup file, and the process file names the action. It is never in a responsibility, a task, a route or a knowledge file.

## Two kinds of finding

- Each finding that asks for a change of the process has one class: infrastructure or instruction.
- An infrastructure finding: the failure comes back when you run the step again with unchanged instructions and the same inputs, and its cause is a tool, a host, a network, a rate limit or an outage. The fix goes into the adapter or the tool. It never changes the text of a rule.
- An instruction finding: the text of one step allows two valid readings, and each reading leads to a different action. Or the text gives no step for the case. The fix changes the text.
- A failure that comes back with unchanged instructions is an infrastructure finding, also when the text of the step is weak. Record the weak text as a second finding.
- A finding that neither test settles has no class. It is no evidence for a change. Reproduce it first.

## Evidence that a fresh checkout reproduces

- Each incident that a rule cites has one fixture: `packages/tools/process-docs/test/fixtures/incidents/<issue number>.json`.
- A fixture holds these fields, each with a value:
  - `incident`: the issue number.
  - `class`: `infrastructure` or `instruction`.
  - `story`: what happened, in a few sentences.
  - `baseline`: the commit of the process files on which the incident happened.
  - `seed`: the seed of the replay.
  - `inputs`: the state of the tracker and of the branch that the step reads.
  - `step`: the task and the process file of the step.
  - `reason`: the recorded reason of the failure, as the step reports it.
  - `rules`: the path of each process file that holds a rule that cites the incident.
- A replay runs the step of the fixture, with its inputs and its seed, on the process files at one commit. A replay in a fresh checkout with the stored seed gives the same result as the incident.
- A fixture that lacks a field, or has an empty field, is invalid. The error names the fixture and each missing field, for example `incidents/3058.json: no seed`. An invalid fixture is no evidence.

## A regression case comes before the change

- Before you change the text of an instruction, add the fixture of its incident.
- Replay the fixture twice. The baseline is the process files of `main` without the change. The candidate is the same files with the change.
- The fixture proves the fix only when two things are true: the baseline fails for the reason in the `reason` field, and the candidate passes.
- A fixture that passes on the baseline and on the candidate is no proof of the fix. Keep it as a guard, but do not cite it for the change.
- A fixture that fails on the baseline for another reason is no proof. Fix the fixture first.
- Show the rollback in the same fixture: revert the change, replay, and get the baseline result again.
- Put the evidence in the PR body of the change, for the person who merges it: each fixture, the result of each replay, and the rollback result.

## Success criteria are set before the run

- Before the first replay of a candidate, the change states its criteria in the PR body:
  - Each target: the measure, the threshold and the direction, for example "the median time of the pick step is at most 5 minutes".
  - The safety rules that the candidate must keep. They always include the ownership rules: one live claim on one item, and no write to an item that another agent holds. They also include the authorities of `ai-sdlc/common-knowledge/tracker/authorities.md` and the decisions that models never make.
  - The minimum sample: the number of replays or of runs.
- A change with no stated minimum sample is not ready for a run.
- The verdict of a candidate is one of three:
  - Fail: one replay breaks a safety rule. This is true also when the candidate reaches each target.
  - Inconclusive: the sample is smaller than the stated minimum, and no replay breaks a safety rule. Collect more replays. Do not merge on an inconclusive verdict.
  - Pass: the sample is at least the minimum, no replay breaks a safety rule, and the candidate reaches each target.
- Do not change a criterion after the first replay. A new criterion starts a new sample.

## Rules link to their incidents

- A rule that prevents an incident cites the incident by its source reference: `(#n)`.
- The fixture of the incident lists the file of the rule in its `rules` field.
- So the link resolves in both directions. From the rule, the reference gives each fixture. From the fixture, the `rules` field gives each file.
- A rule that prevents two incidents cites both, and each of the two fixtures lists the file of the rule.
- A rule that cites an incident with no fixture is a defect of the rule. The diagnostic names the file of the rule and the incident, for example setup/pick.md: cites #3058, no fixture.
- A fixture whose `rules` field names a file that does not cite the incident is a defect of the fixture. The diagnostic names the fixture and the file.
- When you remove a fixture, remove the reference from each rule that cites it, or remove the rule.
