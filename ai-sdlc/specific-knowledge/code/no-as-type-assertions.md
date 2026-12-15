# No as type assertions

No `as` type assertions in `packages/*/src`, `tools/scripts` or tests. Only `as const` and `satisfies` are allowed. Narrow an unknown value with a type guard that tests the shape. A type-test fixture states an expected type with `satisfies` or a typed helper.
