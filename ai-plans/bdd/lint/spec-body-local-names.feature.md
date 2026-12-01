# Feature: an op spec never names a body local, a callback parameter or a shadowed import (T-1395)

Source: follow-up of T-1382 and T-1389 (`suggest.ts` wrote `typeof <name>` for named handlers, `forEach` / `all(xs.map(f))` callbacks and operands without a scope check). Mirrored in `packages/lint/test/rules/migrate-gen-spec-body-local-names.spec.ts` (migrate-gen and migrate-combinators, both hosts), the kit spec `packages/lint/test/kit/spec-scope.spec.ts` and the real-codemod spec `packages/cli/test/codemod-op-spec-body-local-names.spec.ts` (multi-pass codemod, tsc against a consumer, second run, repair stage).

Rule: an op spec is written where the migrated expression stands. A name declared inside that expression is out of scope there: a local of the generator body, a parameter of a callback, a block local that shadows an import. Every name a spec reads with `typeof` is checked against the outermost node between the query and the spec (the "site": the generator body for migrate-gen, the callback for a `flatMap` body, the replaced call for the other rules); a query that names anything the site declares, at any depth, is dropped.
- A callback, handler or operand dropped that way gets the inline-arrow fallback of T-1389: a recover keeps `Deps<q>` of its operand (when that is in scope) and no errors entry; any other call or operand is used with no spec entry. The repair stage then adds what tsc reports.
- A name declared outside the site stays: a module name, a parameter of a function around the generator, a parameter of `Effect.fn` (it stays on the arrow around the op), a global the module never declares.
- The check is conservative: a name the site declares anywhere, even in an unrelated callback, counts as declared. A reject only costs the fallback, never a wrong spec.
- Exception (found by the T-1399 codemod spec after the main merge): a body local that migrate-cache moves to module level after migrate-gen (T-1317, T-1399: `const name = yield* Cache.make(...)` or `yield* Effect.map(Cache.make(...), f)` as a single `const` statement of the generator body, reading nothing bound around the generator, the name free in the file) is in scope at the op spec, so a later `yield* name(key)` keeps `ReturnType<typeof name>`. The check reuses migrate-cache's own hoist conditions (`hoistsFromGenerator` in `migrate-cache/hoist.ts`). Mirrored in `packages/lint/test/rules/migrate-gen-spec-hoisted-memo.spec.ts`.
- The repair stage passes no site: its view has no parameters, and it checks the scope of the use itself (T-1371/T-1379).
- The kit holds the check (`kit/spec-scope.ts`: `typeofRoots`, `declaresWithin`, `inScopeAt`, and T-1389's `isModuleName`, moved there unchanged).

Scenario (valid): `Effect.forEach(xs, deliver)` over an imported `deliver` keeps its entries.
Scenario (valid): `yield* svc.load()` inside a function `make(svc)` that returns the generator keeps `ReturnType<typeof svc.load>`: `svc` is in scope where the op is written.
Scenario (valid): `Effect.fn('send')(function* (deliver) { ... all(xs.map(deliver)) })` keeps `typeof deliver`: the parameter stays on the arrow around the op.
Scenario (valid): `recover(fanOut(e), { Missing: onMissing })` with an imported `onMissing` keeps the recovered entries.
Scenario (invalid): `Effect.forEach(xs, send)` and `all(xs.map(send))` with a body-local `send` add no entry.
Scenario (invalid): `recover(fanOut(e), { Missing: onMissing })` and `Effect.catchTag(fanOut(e), 'Boom', onBoom)` with a body-local handler keep `Deps<ReturnType<typeof fanOut>>` only.
Scenario (invalid): `yield* job`, `yield* run()` and `yield* settle(job)` over body locals add no entry.
Scenario (invalid): `Effect.forEach(xs, (x) => x.load())` adds no entry: `x` is the callback's parameter.
Scenario (invalid): `Effect.forEach(xs, (deliver) => deliver())` adds no entry: the parameter shadows the import.
Scenario (invalid): a body local `lookup` that shadows the import, and one declared in a block around the yield, add no entry; the spec never names the imported `lookup` for them.
Scenario (invalid): `recover(job, { Boom: onBoom })` over a body-local operand adds no entry at all.
Scenario (exceptional): `all([lookup('a'), run()])` with one body-local member adds no entry for the whole call.
Scenario (exceptional): a name the body declares only in an unrelated callback parameter still counts as declared inside the generator (the check is conservative), so `yield* lookup('k')` next to `xs.map((lookup) => lookup)` adds no entry.
Scenario (exceptional): a name declared nowhere in the module (a global) is in scope everywhere and keeps its entry.
Scenario (invalid, migrate-combinators): `Effect.flatMap(load(), (user) => user.notify())` states the entries of `load()` only; `(user) => notify(user)` also states those of `notify`.
Scenario (kit, valid): `typeofRoots` lists the root after each `typeof` in order; `inScopeAt` keeps a query whose roots the site does not declare and a query with no `typeof`; `declaresWithin` sees a parameter, a nested `var` and a catch binding; `isModuleName` accepts a top-level import and declaration read inside a nested arrow.
Scenario (kit, invalid): `inScopeAt` drops a query naming a local, a callback parameter or a block local of the site; `declaresWithin` does not see a name the node never declares; `isModuleName` rejects a name bound by a parameter, an enclosing body or a block, and a name the module never declares.
Scenario (kit, exceptional): `inScopeAt` keeps no query as no query; `isModuleName` proves nothing without parent links.
Scenario (real codemod, multi-pass, valid): generators that map `targets` with a body-local callback, recover `fanOut` with a body-local handler, yield a body-local op, map `sources` with `(s) => s.load()`, call a body local that shadows the import `lookup`, and an `Effect.fn` whose parameter is the callback migrate with no error; no op spec names `send`, `onMissing`, `job`, `s` or the shadowed `lookup`; the `Effect.fn` spec keeps `typeof send`; tsc reports only `use:` items and the consumer pins, never an unknown name; a second run changes nothing; the repair stage exits 0, leaves nothing, and every consumer pin (exact errors and deps, both directions) holds.
Scenario (real codemod, exceptional): a generator that maps `targets` with a body-local callback over `lookup` and yields nothing else names no `send`; tsc first reports only `use:` items; after repair the only diagnostic left is `use: dep not declared: store`.
Scenario (hoisted memo, valid): `const getA = yield* Effect.map(Cache.make(...), (cache) => (key) => Cache.get(cache, key))` then `yield* getA('a')` keeps `ErrorOf<ReturnType<typeof getA>>` and `Deps<ReturnType<typeof getA>>`; `const cache = yield* Cache.make(...)` then `yield* cache('a')` keeps the entries of `cache('a')`.
Scenario (hoisted memo, invalid): a construction that reads a local of the generator body, the same name declared by two generators of the file, and `Effect.flatMap(Cache.make(...), f)` are not hoisted, so the later call adds no entry.
Scenario (hoisted memo, exceptional): a construction declared in a block of the body, or with `let`, is not hoisted, so the later call adds no entry.
Scenario (pin moved, T-1261): without the memo name in the list, `const cache = yield* itemCache; yield* cache('a')` gives `op<{ errors: ErrorOf<typeof itemCache>; deps: Deps<typeof itemCache> }>`; the later `cache('a')` adds no entry, because `cache` is a body local.

Unit tests are generated from this BDD description.
