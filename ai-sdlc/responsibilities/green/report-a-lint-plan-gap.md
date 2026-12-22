# Report a lint plan gap

<when>

- The item is in green, and the plan is approved.
- The changed-lint check reports findings in a touched file that the plan does not list.

</when>

<do>

- Add the effect `comment` with the marker <fact>tracker.markers:lint-plan-gap</fact> and the files.
- Keep the branch and the PR. Add the effect `convert-pr-to-draft`.
- Add the effect `swap-state-label` from `green` to `plan`, with the row `lint-plan-gap`. It is the last effect.
- Add no effect `push`.
- The outcome is `handed-off` with the release reason `handoff`.

</do>

<then>

- Next state: plan. This wins over the normal plan gap.
- Skip the rest of the list that sent you.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/repository/knowledge/checks.md`
- `ai-sdlc/repository/knowledge/migration.md`

</knowledge>
