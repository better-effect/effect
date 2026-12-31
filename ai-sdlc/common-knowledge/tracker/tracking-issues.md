# Tracking issues

- A log issue collects comments. Find it by its label, never by its number. One issue with the label is open at a time.
- A closed log issue holds no order. An order of a person to the team, such as a wind-down, is in the body of the open sweep log.
- The question queue: the open issue with the label <fact>tracker.labels:question-queue</fact>.
- The sweep log: the open issue with the label <fact>tracker.labels:sweep-log</fact>. It also holds the start and the end line of each runner (<fact>tracker.markers:contribute-start</fact>, <fact>tracker.markers:contribute-end</fact>) and the lease of each single-job slot (<fact>tracker.markers:job-lease</fact>).
- A line `STOP CONTRIBUTE` in the body of the open sweep log stops each runner of each machine, and `STOP CONTRIBUTE <prefix>` stops the runner of one machine. Each runner drains and holds while the line is there. Only a person writes it.
- The polish issue: the open issue with the label <fact>tracker.labels:kind-process-polish</fact>.
- At <fact>limits:log-rotation</fact>, the writer files the next log issue first: the same label, the same title with the next number, and a body that links the old one. Then it posts a link to the new one on the old one and closes the old one.
- The epics: `ai-sdlc/repository/knowledge/sources.md`. Find an epic by its <fact>tracker.labels:epic-name</fact> label, never by its number.
- The issue of an outside event: `ai-sdlc/common-knowledge/tracker/outside-events.md`.
- A tracking issue is a view. It is never the source.
