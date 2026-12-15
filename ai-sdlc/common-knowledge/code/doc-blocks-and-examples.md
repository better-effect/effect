# Doc blocks and examples

- A public export is a name that an entry in `PUBLIC_ENTRIES` of `tools/scripts/changed-lint-public.ts` exports: today the kernel and schema entries. Read that list. Other packages have no public exports for this rule.
- A `/** */` block on any other name fails the lint rule `no-comments` with the message id `docNotPublic` (`packages/lint/src/rules/no-comments.ts`). Measure it with <action>build:changed-lint</action> on the file; do not plan a doc block there (#2895).
- A public export can have one `/** */` block.
- The block holds one summary sentence, the tags `@deprecated`, `@internal` or `@mirrors <target>`, and `@see` to its doc page. The link has the form `https://better-effect.dev/api/<package>/<name>`, with no query and no fragment. The lint rule `see-link-resolves` (`packages/lint/src/rules/see-link-resolves/judge.ts`) reports any other form as malformed, and a link to a page that its page list does not hold as dead. The repository config gives the rule no page list yet (#2861), so each `@see` link is dead today. A plan round of #945 found the form only in a test fixture (15 Dec).
- The block has no `@example`.
- Examples live only in doc pages and recipes.
- CI type-checks and runs every code sample.

<setup>

- `ai-sdlc/setup/build.md`

</setup>
