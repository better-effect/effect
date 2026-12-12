# Lint presets

- The repository lints with the strict set from `@better-effect/lint/internal`.
- The root of the lint package exports only presets for users.
- `strict` forces the adoption of better-effect. It is the default that `upgrade` and `init` write.
- `adopt` is every strict rule at `warn`.
- `recommended` is opt-in.
