# Responsibilities

One file per responsibility. A responsibility is one thing that must get done. Any agent can hold it. The files in `decide/` belong to a person.

## Schema

- `ai-sdlc/common-knowledge/schemas/responsibility.md`

## Folders

- A state of an issue: `backlog/`, `plan/`, `plan-review/`, `red/`, `red-review/`, `green/`, `code-review/`, `merge/`. The stage label names the folder. An issue without a stage label is in `backlog/`.
- `waiting-on-a-person/`: the label `wait:owner` (<fact>tracker.labels:waiting-on-a-person</fact>). The question desk works here.
- `any-stage/`: responsibilities that can start in more than one state.
- `open-pr/`: checks on every open PR.
- `sessions/`: checks on the running agents.
- `ai-sdlc/tasks/run-the-team.md`: the steps of one sweep, in order.
- `verify/`, `release/`, `operate/`, `improve/`: work that no stage label covers yet.
- `process-docs/`: the work on these files themselves.
- `decide/`: what a person decides.
