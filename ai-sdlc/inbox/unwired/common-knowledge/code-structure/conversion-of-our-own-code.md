# Conversion of our own code

- Convert a file when you touch it.
- When the conversion goes over the size limit, it is its own PR first.
- Split a file over 400 lines in the same PR.
- A data table is split under 400 lines too. It is never an exception.
- A conversion runs the scoped `check --fix` step first. It is replayed, never waived.
- The agent step is waived for every dogfood conversion until its issue merges. The dogfood line then records `fixed-by-agent-step=0`.
- A verified commit with the trailer `Mechanical-sweep: <rule id>` passes the changed-lint check.
