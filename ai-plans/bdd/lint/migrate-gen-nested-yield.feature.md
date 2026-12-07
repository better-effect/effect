# Feature: migrate-gen rewrites a yield* inside another yield*'s operand (T-1330)

Extends `migrate-gen-yield-shapes.feature.md` (T-1313). Header scenarios of `packages/lint/test/rules/migrate-gen.spec.ts`; CLI: `packages/cli/test/codemod-gen-nested-yield.spec.ts`; parity: `tools/fixtures/lint-parity/migrate/{src,expected,findings}/gen-nested-yield.*`. Unit tests are generated from this description. It supersedes the T-1313 scenario "a yield inside the operand of another yield keeps the fallback".

Rule: the inner yield is rewritten first and the outer operand is copied with that text in place (inside-out); the spec entries of the inner read come first. The fallback stays only where no text exists: a failure inside an operand, and a yield that is directly the operand of another yield.

Scenarios: see the `## Yields inside another yield's operand (T-1330)` block of the lint spec header (router-style clock read in an object member, three levels deep, service member as argument, clock read in `Effect.succeed`, fallback for failure-in-operand and `yield* (yield* a)`), and the four CLI scenarios in the CLI spec header (converted in one run, idempotent second run, failure-in-operand fallback, no generator).
