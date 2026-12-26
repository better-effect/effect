# Replace the stubs and remove the old shapes

<when>

- RED left stubs, or types that take the old shape and the new shape.

</when>

<do>

- Replace every stub with the implementation.
- Find each stub that is left in the files of the plan, and replace it. The runner runs the stub check before the push.
- Remove the old shape from each type that takes both shapes. Compare it with the final type of the plan: no check finds an old shape. Move the callers that the plan lists.

</do>

<then>

- A frozen test still uses the old shape: `ai-sdlc/responsibilities/any-stage/report-a-plan-gap.md`.
- Next: `ai-sdlc/responsibilities/green/commit-and-push.md`.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/stubs.md`

</knowledge>
