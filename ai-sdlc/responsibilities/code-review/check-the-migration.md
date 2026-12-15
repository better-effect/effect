# Check the migration in the code

<when>

- You review code that touches a file that was not converted.

</when>

<do>

- Convert on touch applies. Check that the full lint of the changed files passes.
- Check that each touched file is converted whole, or that its dogfood child merged first.
- A dogfood child: check the dogfood line. Check that each hand fix that a tool should have made has its own gap issue.
- A dogfood child that converts a source file: check that the file is in the changed-lint list, and that the gate output shows no findings.
- Check that no airlock call is outside the airlocks folder and the kernel.

</do>

<then>

- Next: `ai-sdlc/responsibilities/code-review/check-the-clean-room.md`.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/migration/border-folder.md`
- `ai-sdlc/repository/knowledge/migration/code-migration-rules.md`
- `ai-sdlc/repository/knowledge/migration/convert-on-touch.md`
- `ai-sdlc/repository/knowledge/migration/convert-with-our-own-tools.md`
- `ai-sdlc/repository/knowledge/migration/every-new-lint-rule-or-feature-lands-with-a-sweep-issue-unde.md`
- `ai-sdlc/repository/knowledge/migration/proof-of-no-finding.md`
- `ai-sdlc/repository/knowledge/migration/scope.md`
- `ai-sdlc/repository/knowledge/commands/changed-lint.md`
- `ai-sdlc/repository/knowledge/commands/dogfood-tool-steps.md`
- `ai-sdlc/common-knowledge/tracker/tracking-issues.md`

</knowledge>
