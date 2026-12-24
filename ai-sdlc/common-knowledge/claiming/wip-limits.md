# WIP limits

## The limit of each stage

- A WIP limit is the most items that one stage, or one group of stages, holds before new work waits. The limits file holds each value. Only a person changes a value, with a change to that file.
- Plan: the intake limit, <fact>limits:intake</fact> Its value is the first number of the line: the most pickable issues in plan. The sweep and the triage take issues into plan. Each holds its own lease, so one sweep and one triage run at a time. Each counts the pickable issues in plan right before it takes, and each obeys the same limit. So the count can pass the limit by at most one pass: 20 issues of the triage, or 5 of the sweep.
- Plan review: <fact>limits:wip-plan</fact> It counts the issues in plan review.
- Red review, green, code review and merge share one limit: <fact>limits:wip-code</fact> It counts the issues in the four stages together.
- Red has no limit of its own. It fills only from approved plans, and the limit of plan review holds the plans before them.

## Which lines are held

- New work is a line in plan or red on an issue with no open PR and a priority below P0.
- The limit of plan review guards new work in plan. The limit of the four code stages guards new work in red.
- A line of new work is held while its guarded stages are full: their count is equal to the limit or above it.
- A line with the priority hotfix or P0 (<fact>tracker.labels:priority-hotfix</fact>, <fact>tracker.labels:priority-p0</fact>) is never held.
- A limit never holds a hand-off or a review. An author posts the ready marker and moves the label, also when the next stage is full. A reviewer reviews as usual.
- The pick tool keeps its own copy of the two values. A change of the limits file reaches the check of the runner before a held line, not the sort of the tool, until a later change makes the tool read the file.
- A held line sorts after the lines that are not held, as the pick order says.
- The hold of a RED is soft: a held RED can still be taken when nothing else is free.
- The hold of a plan is hard: nobody takes a new plan while plan review is full, also when nothing else is free. For this hard hold, an issue in plan review with an open dependency does not count, because no reviewer can take it. With such an issue in the count, the hold is soft. The hold is soft too when a person gave the runner a list of issues (`--only`), and when the limit is invalid.

## The limits of the runner

- The runner has three more limits. They stand in the key `flow` of `ze-factory/config/ze-factory.json`. Only a person changes a value. A value of 0 turns a limit off.
- `flow.maxOpenPrs` is the most open PRs of the whole repository. The count holds every open PR, also a draft and a PR with no issue. It also holds each claimed RED that has no PR yet.
- At this limit the runner takes no line of plan, plan review or red on an issue with no open PR. This hold is hard: a slot with no other line waits.
- At this limit the runner takes the other lines with the latest stage first.
- `flow.softOpenPrs` is a soft hold. At this count the same lines come after all other lines. A slot can still take one when nothing else is free.
- `flow.planBuffer` is the most approved plans that wait for RED. The count holds the issues in red with no open PR and no claim. At this limit the runner takes no new plan.
- These limits never hold a line with an open PR, a line with the priority hotfix or P0, or the claim of the slot itself.
- The limits bind only a runner. Work that a person or another agent starts by hand can open a PR above them.

## What counts

- Count the open issues with the stage label of each counted stage: <action>tracker:list-issues-in-state</action>.
- Do not count an issue with the label <fact>tracker.labels:waiting-on-a-person</fact>, <fact>tracker.labels:epic</fact>, <fact>tracker.labels:kind-tracking</fact> or <fact>tracker.labels:kind-process-polish</fact>.

## Valid limits

- A valid limit is a whole number, 0 or more.
- A limit of 0 holds all new work below P0 in its guarded stage.
- A limit below 0, a fraction, a word in place of the number, or a missing line is invalid. Do not use it, and do not fall back on an older value or a default. Treat each line that it guards as held.

## When the stages are full

- A full limit changes no label and needs no person. Held work keeps its stage and sorts last.
- When reviews finish and the count drops below the limit, the lines are no longer held. Intake then goes on by itself.
- A full limit is no shortage of workers. It changes no slot.

## Samples

- The line of <fact>limits:wip-code</fact> reads -1. The limit is invalid. Every new RED below P0 is held. A worker that finds no other free line still takes one. The runner names the line in the trace note of each run that meets it. A RED with the priority P0 is never held.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
