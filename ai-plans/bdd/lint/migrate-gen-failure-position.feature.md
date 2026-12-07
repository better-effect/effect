# Feature: a failure `yield*` that ends a statement becomes `return fail(...)` for the whole statement (T-1378)

Source: T-1251 finding, `const e = yield* new X()` became `const e = fail(new X())`. Mirrored in `packages/lint/test/rules/migrate-gen-failure-position.spec.ts` (migrate-gen alone, both hosts).

Rule: a failure operand is `new X(...)` or `Effect.fail(new X(...))`. A generator never resumes after it, so the statement that holds it ends the op. When the failure `yield*` ends a statement, the rule rewrites the whole statement as `return fail(...)` (a sync-proven generator: `throw ...`) and keeps the statement's own semicolon. A failure ends a statement when it is:
- the expression of an expression statement, with or without parentheses;
- the argument of a `return`;
- the initializer of the only declarator of a declaration that sits directly in a block or a switch case, when no name the declarator declares is read anywhere;
- the right side of a plain `=` whose target is a name or a destructuring pattern, as an expression statement.
The statement may hold no other `yield` outside the failure operand. Any other declarator or assignment of a failure has no automatic rewrite and reports `fallbackYield`: a read of the declared name (later code is unreachable, but dropping the declaration would change what the read refers to), several declarators, a `for` initializer, a member target (its object is evaluated before the failure), a chained assignment, a `yield` in the declared pattern.

Scenario (valid): `if (!ok) { const e = yield* new Boom(); }` with `e` never read becomes `if (!ok) { return fail(new Boom()); }`; the same for `yield* Effect.fail(new Boom())` and for a destructured `const { a } = ...`.
Scenario (valid): `let e;` then `e = yield* new Boom();` becomes `return fail(new Boom());`; the same for `Effect.fail`.
Scenario (valid): `yield* Effect.fail(new Boom());` and `if (a) yield* Effect.fail(new Boom());` become `return fail(new Boom());` and `if (a) return fail(new Boom());`, like `yield* new Boom();`.
Scenario (valid): a declarator in a switch case becomes `case 1: return fail(new Boom());`.
Scenario (valid): `return yield* new Boom();`, `return yield* Effect.fail(new Boom());` and `yield* new Boom()` without a semicolon keep their current `return fail(new Boom())` form.
Scenario (invalid): `const e = yield* new Boom(); return e;` (the binding is read) reports `fallbackYield` and changes nothing; the same for `Effect.fail` and for a `var` read by a function declaration.
Scenario (invalid): `const e = yield* new Boom(), f = 2;`, `for (const e = yield* new Boom(); ;) {}`, `obj.e = yield* new Boom();` and `e = f = yield* new Boom();` report `fallbackYield` and change nothing.
Scenario (exceptional): `(yield* new Boom());` and `((yield* Effect.fail(new Boom())));` become `return fail(new Boom());` (no `(return ...)`).
Scenario (exceptional): `const e = yield* new Boom(yield* a);` becomes `return fail(new Boom(await use(a)));`; `const { a = yield* b } = yield* new Boom();` reports `fallbackYield`.
Scenario (exceptional): in a sync-proven generator, `(yield* new Boom());`, `return (yield* new Boom());` and an unread `const e = yield* new Boom();` become `throw new Boom();`.

Unit tests are generated from this BDD description.
