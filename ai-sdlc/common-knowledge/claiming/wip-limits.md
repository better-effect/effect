# WIP limits

## The limit of each stage

- A WIP limit is the most items that one stage, or one group of stages, holds before new work waits. The limits file holds each value. Only a person changes a value, with a change to that file.
- Plan: the intake limit, <fact>limits:intake</fact> Its value is the first number of the line: the most pickable issues in plan. Only the sweep takes issues into plan, and one sweep runs at a time. So two intakes never compete.
- Plan review: <fact>limits:wip-plan</fact> It counts the issues in plan review.
- Red review, green, code review and merge share one limit: <fact>limits:wip-code</fact> It counts the issues in the four stages together.
- Red has no limit of its own. It fills only from approved plans, and the limit of plan review holds the plans before them.

## Which lines are held

- New work is a line in plan or red on an issue with no open PR and a priority below P0.
- A plan line that came back from plan review with a verdict that asks for changes is new work too: it is in plan and has no open PR.
- The limit of plan review guards new work in plan. The limit of the four code stages guards new work in red.
- A line of new work is held while its guarded stages are full: their count is equal to the limit or above it.
- A line with the priority hotfix or P0 (<fact>tracker.labels:priority-hotfix</fact>, <fact>tracker.labels:priority-p0</fact>) is never held.
- A limit never holds a hand-off or a review. An author posts the ready marker and moves the label, also when the next stage is full. A reviewer reviews as usual.
- The pick tool keeps its own copy of the two values. A change of the limits file reaches the check below, not the sort of the tool, until a later change makes the tool read the file.
- A held line is a soft hold. It sorts after the lines that are not held, as the pick order says. It can still be taken when nothing else is free.

## What counts

- Count the open issues with the stage label of each counted stage: <action>tracker:count-issues-in-state</action>, once for each stage. Add the numbers. The action leaves out the issues of the next line, and its count is exact also above 100.
- Do not count an issue with the label <fact>tracker.labels:waiting-on-a-person</fact>, <fact>tracker.labels:epic</fact>, <fact>tracker.labels:kind-tracking</fact> or <fact>tracker.labels:kind-process-polish</fact>.

## The check before a held line

The pick tool sorts held lines last, but its lines do not say which line is held, and its list can be old. So before you claim a line of new work below P0:

1. Read the limit that guards the line. When it is invalid, the line is held: see the section on valid limits.
2. Count the guarded stages. When the count is below the limit, the line is not held. Claim it as usual.
3. When the count is equal to the limit or above it, the line is held. Look again for a free line that is not held: run <action>pick:next</action> once more, with the flag `--no-cache`.
4. When that list has a free line that is not held, take it in place of the held line. A line that a check before the claim skips is not free, for example a review that you may not work (`ai-sdlc/common-knowledge/claiming/what-you-may-work.md`).
5. When it has none, claim the held line as usual. The hold is soft: a held line is better than no work.

- Run the check once for each line. Do not wait for a free place.
- The check reads the board just before the claim. Two workers can pass it at the same moment, and a stage can go one item over its limit. That is accepted: the limit is soft.

## Valid limits

- A valid limit is a whole number, 0 or more.
- A limit of 0 holds all new work below P0 in its guarded stage.
- A limit below 0, a fraction, a word in place of the number, or a missing line is invalid. Do not use it, and do not fall back on an older value or a default. Treat each line that it guards as held.
- Name an invalid limit in the trace note of your run, as a `stop` line on the limits file. A person fixes the line.

## When the stages are full

- A full limit changes no label and needs no person. Held work keeps its stage and sorts last.
- When reviews finish and the count drops below the limit, the lines are no longer held. Intake then goes on by itself.
- A full limit is no shortage of workers. It changes no slot.

## Samples

- The limit of plan review is 15, and 15 issues are in plan review. A planner's list starts with a P2 plan line with no PR. The line is held. The planner runs the pick tool again with `--no-cache`. The new list has a plan review line, which is not held, and the planner's states include plan review: the planner takes that line.
- The same case, and the planner works only plan. The new list has no line that is not held. The planner claims the held P2 plan line.
- The line of <fact>limits:wip-code</fact> reads -1. The limit is invalid. Every new RED below P0 is held. A worker that finds no other free line still takes one. Each run that meets the line names it in its trace note. A RED with the priority P0 is never held.

<setup>

- `ai-sdlc/setup/tracker.md`
- `ai-sdlc/repository/setup/pick.md`

</setup>
