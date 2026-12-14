# Check the spec match

<when>

- You review a plan.

</when>

<do>

- Read each architecture section and each decision that the plan cites. The architecture sections are under `docs/architecture/`, not under `ai-sdlc/`: `ai-sdlc/common-knowledge/sources.md` names the files (#3352).
- Find a cited `DL-<n>` in the decision log: `ai-sdlc/common-knowledge/places/decision-log.md` says where its copy is and how to search it. Find a cited `Q<n>` in the `ANSWER` comment of its question issue. An old question can have no issue that you find: search `docs/architecture/arc42/D1.md` for `Q<n> A`, the answer that a decision row names, and the process docs for `(Q<n>)`. Q75 is the test repair of `ai-sdlc/common-knowledge/pipeline/test-repair.md`. A plan review of #3384 searched the queue #730 and did not find it (14 Dec). A cited `R5 D-<n>` is a row of `docs/architecture/decisions/R5-decision-list.md`. The folder `docs/architecture/arc42/` has no `R5.md` and no `G5.md`. A plan review of #662 searched for them (14 Dec). Do not search the whole tracker for them. Two plan reviews found their cited decisions by a search of the tracker (#1485, #2220, 14 Dec).
- Check that each statement in "What", "Why" and the criteria agrees with them.

</do>

<then>

- Next: `ai-sdlc/responsibilities/plan-review/check-the-criteria.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/sources.md`

</knowledge>
