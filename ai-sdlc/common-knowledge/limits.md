# Limits

- `pr-size`: PR size. Aim for at most 1000 added lines. The hard limit is 2000 added lines. Lines of `.spec.ts` files and of generated files are not counted. Deleted lines are free.
- `module-lines`: A module has at most 400 lines.
- `process-file-lines`: A file in the process docs has at most 400 lines.
- `log-rotation`: A log issue rotates at 2000 comments, 80% of the tracker limit of 2500.
- `sweep-note-lines`: A sweep note has at most 12 lines.
- `lease`: A claim lease is 30 minutes. It starts again at each beat.
- `beat`: Beat at least every 5 minutes.
- `silence`: A session is silent after 15 minutes without activity.
- `findings`: Stop after ten findings in one review.
- `dispute-round`: From round 2, a finding that the author disputes, or that repeats, becomes a question for two models.
- `intake`: At most 20 pickable issues in plan. At least 2 for each active planner. At most 5 new ones in one sweep.
- `re-route`: At most five waiting questions re-routed in one sweep.
- `naming`: At most ten new questions in one naming pass.
- `sweep`: The sweep runs every 5 minutes.
- `watch`: The watch runs every 30 minutes. The sweep note must be younger than 20 minutes.
- `stale-pr`: A PR is stale after 2 hours without activity.
- `planning-bottleneck`: More than 15 pickable plan reviews, or more pickable plans than planners.
- `watch-minimum`: The watch keeps at least 10 pickable P0 or P1 issues.
