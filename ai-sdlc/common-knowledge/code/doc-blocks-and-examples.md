# Doc blocks and examples

- A public export is a name that an entry in `PUBLIC_ENTRIES` of `tools/scripts/changed-lint-public.ts` exports: today the kernel and schema entries. Read that list. Other packages have no public exports for this rule.
- A public export can have one `/** */` block.
- The block holds one summary sentence, the tags `@deprecated`, `@internal` or `@mirrors <target>`, and `@see` to its doc page.
- The block has no `@example`.
- Examples live only in doc pages and recipes.
- CI type-checks and runs every code sample.
