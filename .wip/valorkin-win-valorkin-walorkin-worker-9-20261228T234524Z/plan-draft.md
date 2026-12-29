Base: 4fe9bfa4f49d376ab82eb32d3bbc658a0f150cb8

## 🎯 What

`migrate` gets the rule `migrate-sql`. In a file that imports an `@effect/sql-*` driver, a `withTransaction` call becomes `transaction(body, { retryOnError: false })`, imported from the generated airlock. The option carries the `@deprecated` compat marker of DL-121. The airlock is `airlocks/kysely.ts`, or `airlocks/drizzle.ts` when the project already depends on Drizzle. A driver with no dialect gets a row in the migration report.

This issue is the first slice. The client, the layers and the statements are #3715.

## 🧠 Why

- `packages/lint/src/mapping` holds no SQL row, and no migrate rule reads an `@effect/sql-*` import: `isEffectSource` (`packages/lint/src/rules/migrate-imports/support.ts`) accepts only `effect` and `effect/*`. SQL code passes the codemod with no rewrite and no report row.
- The airlocks exist on main (#419, #420), with savepoints (#2253) and with the option `retryOnError: false` (#4759). `generateModules` writes one when a migrated file imports it. No rule writes that import.
- DL-569 is the [owner answer to Q482](https://github.com/better-effect/effect/issues/449#issuecomment-8012261068), recorded in #3706: Kysely is the default; a project that already depends on Drizzle gets Drizzle; the migration reads `package.json` first. It closes Q-MIG-03.

## ✅ Acceptance criteria

1. **Given** a project without `drizzle-orm` and a file that imports `@effect/sql-pg` and calls `withTransaction` on its client, **when** it is migrated, **then** the call is `transaction(body, { retryOnError: false })`, the file imports `transaction` from `airlocks/kysely.ts`, and that airlock is written.
2. **Given** a driver without a dialect for the chosen library, **when** the file is migrated, **then** a report row names the driver and what to use instead, and the code of that driver stays as it was.
3. **Given** the PR, **when** `pnpm check` runs, **then** every gate passes.
4. **Given** the file of criterion 1 in a project whose `package.json` names `drizzle-orm`, **when** it is migrated, **then** the import is from `airlocks/drizzle.ts`, also when `kysely` is a dependency too.
5. **Given** a file with no `@effect/sql-*` import, **when** it is migrated, **then** `migrate-sql` changes and reports nothing. Callers that did not change still work.
6. **Given** a rewritten file, **when** it is migrated again, **then** the text does not change, and no rewrite turns a retry on.
7. **Given** the project of criterion 1 and a `withTransaction` call inside the body of another one on the same client, **when** it is migrated, **then** both calls are rewritten, so that the airlock runs the inner one as a savepoint. With a driver whose route has no confirmed savepoints, both calls stay as they were, and a report row names that driver.
8. **Given** the project of criterion 1, **when** it is migrated, **then** each rewritten call has `{ retryOnError: false }` and no `idempotent` mark, so that the airlock runs the body once, as Effect SQL did. The message of the rewrite and the migration guide say how a developer turns the retry on.
9. **Given** the project of criterion 1, **when** it is migrated, **then** each `retryOnError: false` that the rule writes has the marker `compatMarker('transaction-no-retry')` directly in front of it, `compatMarks` of `report.json` lists each one with file and line, and the `migrate-from-effect` preset gives one warning for each. A second run adds no marker, no entry and no warning.

The code in criteria 1 and 8 is shown without the comment of criterion 9.

**Scenario, expected result and evidence**

The user is a developer who runs `upgrade` on a project that uses Effect SQL. "Evidence" is what a throwaway draft showed; the draft is no delivery. "Proof" is a planned test: none is written yet.

| # | User scenario | Expected result | Evidence | Proof |
|---|---|---|---|---|
| 1 | A pg project without Drizzle has a `withTransaction` call | The call is rewritten; `airlocks/kysely.ts` is written and imported | Draft: rewritten in ESLint and oxlint, with a real op context; `upgrade` wrote the airlock | `[MSQ-04]`, `[MSQ-05]`, `[MSQ-14]`, `[MSQ-21]`, `[MSQ-26]`, `[MSQ-30]`, `[MSQ-31]`, `[MSQ-32]`, `[MSQ-42]`, `[MSQ-47]`, `[MSQ-48]`, `[MSQ-53]` |
| 2 | A project uses ClickHouse, or D1 without Drizzle, alone or next to pg | `report.json` names the driver and its replacement; the driver code is unchanged | Draft: `fallbackDriver` and no edit; a type-only import gives no row | `[MSQ-08]`, `[MSQ-17]`, `[MSQ-25]`, `[MSQ-49]`, `[MSQ-54]` |
| 3 | A maintainer runs `pnpm check` on the PR | Every gate passes | Not run. The pinned values are measured: see "Measurements" | `pnpm check`, locally and in CI |
| 4 | The pg project depends on `drizzle-orm`, alone or with `kysely` | The import is from `airlocks/drizzle.ts` | Draft: `upgrade` wrote and imported it; a file that loads the other airlock stays as it is | `[MSQ-06]`, `[MSQ-15]`, `[MSQ-16]`, `[MSQ-18]`, `[MSQ-20]`, `[MSQ-50]`, `[MSQ-55]` |
| 5 | A project has files with no SQL driver import | `migrate-sql` does nothing there | Draft: no report. With a silent rule all 2434 CLI cases passed | `[MSQ-12]`, `[MSQ-33]`, and the existing codemod specs |
| 6 | The developer runs the migration a second time | No file changes, no retry is on | Draft: the output of each rewrite gives no new report, in both hosts | `[MSQ-13]`, `[MSQ-19]`, `[MSQ-35]`, `[MSQ-51]` |
| 7 | A pg project has a transaction inside a transaction | Both are rewritten. For libSQL with Kysely, or when one of the two is cast or computed, neither is, and a row names the driver | Draft: all forms as expected | `[MSQ-23]`, `[MSQ-24]`, `[MSQ-29]`, `[MSQ-45]`, `[MSQ-46]`, `[MSQ-52]` |
| 8 | The body also sends an e-mail, and the database reports a deadlock | The body runs once, one e-mail is sent, the failure is `Deadlock` | On main: `mayRetry = options?.retryOnError !== false && body.idempotent === true` | `[MSQ-28]`, `[MSQ-29]`, `[MSQ-34]`, `[MSQ-44]`; `[TX-30]` to `[TX-33]` of #4759 for the single run |
| 9 | Later the team asks which options it can remove | The code marks each one, the report lists it, and `check` warns and says how | By reading: `compatMarker` is on main. The report section is #347 and the warning is #1471; both are open | `[MSQ-57]`, `[MSQ-58]`, the `[DL-236]` cases of the table |

## 📦 Surfaces

- **Public API and types** (`@better-effect/lint`): `RuleID` and `RuleName` gain `'migrate-sql'`. `GeneratedModuleID` gains `'airlocks/kysely.ts'` and `'airlocks/drizzle.ts'`. The unions only widen, so no caller has an old shape to move. The generator of #1471 adds the rule `no-legacy-transaction-no-retry` from the new table row.
- **Internal entry** (`@better-effect/lint/internal`): new export `SQL_GENERATED_NAMES`, beside `GENERATED_NAMES` and with the same element type. It is not public.
- **Lint and CLI**: the new rule, with the option `{ sqlLibrary: 'kysely' | 'drizzle' }` (default `'kysely'`). `upgrade` sets it from `package.json`. `RuleOptions` does not change: it lists no migrate rule.
- **Docs**: the guide section `rule-migrate-sql`, and two rows and one sentence of S-codemod-19.
- **Runtime**: no change.

## 🚫 Out of scope

- The SQL client as a `db` dependency, driver layers, tagged-template statements, new driver packages in `package.json`, and files that import only `SqlClient` from `effect/sql`: #3715
- A client class imported by name from a driver subpath: #3763
- A nested pair with `body.pipe(sql.withTransaction)` on one side, a nested pair of `SqlClient` and a driver client in a file with several drivers, and the source for the savepoints of sqlite-node: #4748
- The helper that writes a marker and the report section: #347. The generator of the warning rules: #1471
- feat(cli): migrate SQL migrations to Kysely Migrator (C-26)
- Workflows (OS-06), event log (OS-13) and persistence (OS-19): the sources below cite them, but no criterion of this issue covers them

## 🧭 Design

**The driver table is data.** `packages/lint/src/mapping/sql-drivers.ts`:

```ts
export type SQLLibrary = 'kysely' | 'drizzle';

export interface SQLRoute {
  readonly dialect: string;
  readonly from: string;
  readonly driver: string;
  readonly asyncTransaction: boolean;
  readonly savepoints: boolean;
}

export interface SQLDriver {
  readonly source: string;
  readonly client: string;
  readonly instead: string;
  readonly routes: Readonly<Partial<Record<SQLLibrary, SQLRoute>>>;
}
```

`SQL_DRIVERS: readonly SQLDriver[]` holds the rows. `SQL_AIRLOCKS: Readonly<Record<SQLLibrary, GeneratedModuleID>>` names the airlock of each library. Savepoints are a fact of the route: the Kysely airlock throws a defect when the driver of the dialect has none.

The 12 rows are the 12 driver packages of `docs/migration/exports/sql/`. The routes come from OS-04, `docs/conversion/C36-sql-01.md` and `docs/conversion/C37-sql-02.md`.

| Source, client | Kysely route | Kysely `savepoints` | Drizzle route | `instead` |
|---|---|---|---|---|
| `@effect/sql-pg`, `PgClient` | `PostgresDialect` over `pg` | `true` (C36:917) | `drizzle-orm/node-postgres` | `kysely` |
| `@effect/sql-mysql2`, `MysqlClient` | `MysqlDialect` over `mysql2` | `true` (C36:708) | `drizzle-orm/mysql2` | `kysely` |
| `@effect/sql-mssql`, `MssqlClient` | `MssqlDialect` over `tedious` | `true` (C36:440). It has no release, and the airlock skips that step | none | `kysely` |
| `@effect/sql-libsql`, `LibsqlClient` | `LibsqlDialect` of `@libsql/kysely-libsql` over `@libsql/client` | `false`: no source confirms savepoints | `drizzle-orm/libsql` | `kysely` |
| `@effect/sql-pglite`, `PgliteClient` | `PGliteDialect` over `@electric-sql/pglite` | `true` (C36:1552) | `drizzle-orm/pglite` | `kysely` |
| `@effect/sql-sqlite-node`, `SqliteClient` | `SqliteDialect` over `better-sqlite3` | `true` (C37:315, on Kysely in general; #4748 looks for a source on `SqliteDialect`) | `drizzle-orm/better-sqlite3`, no async transaction | `kysely` |
| `@effect/sql-sqlite-bun`, `SqliteClient` | none | - | `drizzle-orm/bun-sqlite`, no async transaction | `drizzle-orm/bun-sqlite` |
| `@effect/sql-sqlite-do`, `SqliteClient` | none | - | `drizzle-orm/durable-sqlite`, no async transaction | `drizzle-orm/durable-sqlite` |
| `@effect/sql-d1`, `D1Client` | none | - | `drizzle-orm/d1`, no interactive transaction | `drizzle-orm/d1` |
| `@effect/sql-sqlite-wasm`, `SqliteClient` | none | - | none | `@sqlite.org/sqlite-wasm` |
| `@effect/sql-sqlite-react-native`, `SqliteClient` | none | - | none | `expo-sqlite` |
| `@effect/sql-clickhouse`, `ClickhouseClient` | none | - | none | `@clickhouse/client` |

`C36:<line>` and `C37:<line>` are lines of the two documents. A Drizzle route with an async transaction has `savepoints: true` (`docs/conversion/C29-effect-sql-01.md`), and one without has `false`, which no message reads. `instead` for WASM and React Native is the choice of this plan: no decision names one. For a driver with a Kysely route, `instead` is read only when Drizzle is chosen.

For libSQL, OS-04 names a generated shim and C36 names the ready `LibsqlDialect`. The plan takes C36, because no shim exists (PC-112). A wrong `savepoints: false` costs a report row; a wrong `true` costs a defect at run time.

MG-26 names Drizzle for D1 and Durable Objects. DL-569 is newer and makes Kysely the default, so a D1 project without Drizzle gets the row that names `drizzle-orm/d1`. The migration adds no second library by itself.

**The drivers of a file** are the packages that the file loads at run time, by package name with or without a subpath. `import type`, and an import whose specifiers are all `type`, select no driver, bind no client and get no message. A mixed import counts, and only its value names bind. A value import that the file uses only as a type still counts: the rule reads no compiler options.

**The clients.** The client tag is `X.X`, for a named import, a namespace of the package, and a namespace of `<package>/<Client>`. A client that the rule follows is a `const` with a plain name, bound from `yield* X.X` or from `await <use>(X.X)`, where `<use>` is proven:

- It is `ctx.use`, or the name that the parameter takes out of the context (`{ use }`, `{ use: load }`).
- Its root name resolves to the first parameter of a function that nothing writes again.
- That function is the body of `op(…)(…)`, and `op` resolves to a value import of `@better-effect/core` (`importedCoreMemberOf`, `contextAccessOf` and `isContextCallee` of `packages/lint/src/kit/core-ops.ts`).

Every other lookup, such as `fake.use`, `fake[use]`, `ctx['use']` or a local `use`, is a read that the rule does not follow.

- `X` is the client of a driver: it belongs to that driver, also when the file imports others.
- `X` is `SqlClient` of `@effect/sql`, `effect/sql` or `effect/unstable/sql`: it can belong to each driver of the file. Its calls are rewritten only when every one has a route with an async transaction.
- Every other read of the tag or of the import (`let`, a destructured client, an inline read, a callback, a new name, an export, an unproven `use`) gets `fallbackClient` at that place, and the calls on its result stay. A read in a type gets nothing.

**The messages.** The catalogue row has six. Their full texts are in the [stored draft]({{url:0}}). The first code span of each message without a fix is the driver package.

| Message | When | Fix |
|---|---|---|
| `fallbackDriver` | The driver has no route for the library. Reported once for each driver, at its first import, so a file that only builds layers gets it too | none; names `instead` |
| `fallbackTransaction` | A routed driver, and: no async transaction, the client or the method is cast, wrapped or computed, `withTransaction` passed as a value, not exactly one plain argument (also a spread, an optional call, a type argument), the file loads the airlock of the other library, or the name is taken | none; gives the reason |
| `fallbackNested` | The call is in a nested group that cannot be rewritten as a whole | none; gives the reason |
| `pendingInner` | A body of the group holds an Effect call that another rule rewrites first | none; a later pass rewrites it |
| `autoTransaction` | None of the lines above applies to the call | the rewrite |
| `fallbackClient` | A routed client has a use that is not `withTransaction`, or is read in a form that the rule does not follow | none; names dialect, module and package. One for each routed driver |

A call gets the first line that applies.

**The fix** of `autoTransaction` is one report with up to three edits:

1. The import `import { transaction } from '<path>';` after the last import, only when the file does not have it yet.
2. The callee becomes `transaction`, or the local name when the airlock import has an alias.
3. `, { <marker> retryOnError: false }` goes after the last token of the argument: before a trailing comma or the closing parenthesis. The text comes from `markCompat('transaction-no-retry', 'retryOnError: false')` of #347. The place comes from the tokens, so `withTransaction((body))` stays one argument.

The import is written only together with a proven rewrite. A global `transaction` alone gives no import and no report. ESLint joins the edits of one report into one range and drops a fix that overlaps, so the first pass writes one call and the import, and later passes write the other calls with no import. The codemod already loops to a fixpoint. The body text does not change. The registry wraps the rule in `keepingComments`.

**The compat piece (DL-121, DL-236).** The option is a compat piece. It gets its own row of `packages/lint/src/compat/table.ts`, last in the table, because the advice of `airlock-no-retry` is wrong here: when a developer only removes the option, a body with no mark does not compile.

```ts
id: 'transaction-no-retry',
written: 'retryOnError: false',
message: "`retryOnError: false` keeps Effect's single run of this transaction body; to retry it after a conflict, check that the body is safe to repeat, mark it with `idempotent(body)`, then remove the option.",
emitter: 'src/rules/migrate-sql/transaction-calls.ts',
reportText: '`retryOnError: false` kept for Effect behaviour (transaction-no-retry): check that the body is safe to repeat, mark it with `idempotent(body)`, then remove the option.',
decisions: Object.freeze(['DL-54', 'DL-56', 'DL-96', 'DL-121', 'DV-14']),
```

- The marker is in the code, once for each rewritten call.
- The report lists it: `compatMarks` of #347 scans the changed files for markers and keeps each id of the table, so this issue adds no report code. The site row of the call stays too.
- The warning is the rule `no-legacy-transaction-no-retry`, which the generator of #1471 makes from the row.

On this Base nothing reads the row: `compatMarker`, `reportText` and `ruleId` have no caller in `packages/*/src`. So this issue depends on #347 and #1471.

**Paths.** The file is `projectRelativePath(context.filename, context.cwd)` (`packages/lint/src/kit/generated.ts`), both when the rule compares an import with the airlock and when it writes one. `main.ts` gives `./airlocks/kysely.ts`, and `src/app.ts` gives `../airlocks/kysely.ts`. `relativeModuleSpecifier` and `generatedImportStyle` write the specifier.

Since #4354 the generate stage can move the airlock to a workspace library, and it rewrites the import to `<library>/kysely` or to a relative path that ends in `airlocks/src/kysely`. So a module is the airlock of a library when its path ends in `airlocks/<library>` or `airlocks/src/<library>`, with `.ts`, `.js` or no extension, and for a package or an alias as well as for a relative path. The next run then uses that import again and writes no second one.

**Two separate questions about airlock imports:**

- Which local names are ours? The value specifiers `transaction` of the chosen airlock. The first one is the callee of the fix. All of them, and `<namespace>.transaction`, count as migrated calls in a group.
- Does the file load the other airlock? Yes for each value import or re-export of that module: named, namespace, side effect, `export … from`, `export *`. Then every call gets `fallbackTransaction` and the file stays. A type-only import does not load it.

**When the name is taken.** With no airlock import, the name is taken when a binding is visible at the call, or when the file reads a global `transaction` anywhere: an import would capture that global. With an airlock import, it is taken when a local name hides the import at the call. A type-only import is a binding, not our import. The rule never mixes two libraries in one file.

**The retry stays off.** Without the option, `transaction` retries a marked body after a deadlock. Effect SQL runs the body once. DL-54 gives the airlock an opt-out that a migration writes, DV-14 asks for it on every generated airlock (RP-02, R-04), DL-56 says that the codemod writes Effect's behaviour explicitly, and DL-96 (Q-MIG-20) allows a mark only where the old code retried. The decisions write `retry: false`; DL-169 names it `retryOnError`. A body that already has a mark keeps it and still gets the option. To turn the retry on, a developer checks that the body is safe to repeat, marks it with `idempotent` and removes the option with its marker.

**Nested transactions.** In Effect SQL a nested `withTransaction` is a savepoint (`docs/conversion/C29-effect-sql-01.md`), and both airlocks do the same. To recognize a transaction is not the same as to allow its rewrite. The rule first collects every call that can be a transaction, then groups the calls by their outermost one, then decides:

- A call on a followed client through `withTransaction`, also through `as`, `!`, `satisfies`, an optional chain, parentheses or a computed name. Only the plain form can be rewritten. A computed name that is no text counts too, because it can be `withTransaction`.
- A call of our airlock import. It has no driver any more.
- Any other call of a member or a function named `withTransaction`. Its client is not known. It has effect only inside a group with a call of the first kind, and gets no report of its own.

For a group:

- The whole group stays when one call has no rewrite, when it holds a call with an unknown client, when the calls belong to different drivers, or when the route has `savepoints: false`. A rewrite of one call only would move the other one out of its transaction.
- The group waits while one body is pending: both or neither.
- Otherwise each call is rewritten. Either order is safe: with the inner call first, the airlock call is inside a `withTransaction` for one pass only. The first pass writes the inner call, because its joined range ends first.

**Mapping row and key.** Only `autoTransaction` has a row and a key. The row, word for word, because each change moves the pinned hash:

```ts
build('@effect/sql', 'withTransaction', {
  replacement: '`transaction(body, { retryOnError: false })` from the generated transaction airlock',
  introduces: ['transaction'],
  fix: 'auto',
  rule: 'migrate-sql',
  anchor: 'rule-migrate-sql',
  source: 'migration-automatic',
})
```

The rule metadata: `'migrate-sql': { group: 'MG-26', outcome: 'defaulted', confidence: 'medium', deviations: ['DV-14'], decisions: ['DL-05', 'DL-54', 'DL-96', 'DL-569'] }`. The key: `'migrate-sql/autoTransaction': '@effect/sql.withTransaction'`. A key such as `Sql.withTransaction` would clash with a client that a user names `Sql`.

The messages without a fix get no row: `mapping-phase3.spec.ts` requires `fix: 'auto'` on each row of a migrate rule. `residualOf` (`packages/cli/src/codemod.ts`) takes their first code span as the key, so the report row has the driver as its key, the target `byo-package`, the group `unmapped` and the whole message as its reason.

**The choice.** `sqlLibraryOf(manifest)` in `packages/cli/src/sql-library.ts` gives `'drizzle'` when `drizzle-orm` is in `dependencies`, `devDependencies`, `peerDependencies` or `optionalDependencies`, else `'kysely'`. The pipeline calls it once and passes the value to `codemodStage` (`ruleOptions: { 'migrate-sql': { sqlLibrary } }`) and to `reportStage`. `check` runs no `migrate-*` rule.

**The report names the right airlock.** `SQL_GENERATED_NAMES` holds `transaction` twice, one for each airlock. It is apart from `GENERATED_NAMES`, because `migrate-imports` keys that list by name. `generatedNamesOf` in the CLI reads both lists. When a project already imports the other airlock, both modules are generated in the run, and the filter by module keeps both names. So `buildRunReport` also drops each name for which `isOtherAirlock(entry.module, inputs.sqlLibrary)` is true.

**Hostile input (PC-053)**

| Object | Read | Result |
|---|---|---|
| `manifest` of `sqlLibraryOf` | Each field: `Object.hasOwn` once, then one read; then `Object.hasOwn` of `drizzle-orm` once. The version is not read | The caller passes the result of `JSON.parse`. Missing, `null`, an array or a text gives Kysely. `__proto__` finds nothing. A getter or a proxy trap that throws: the error passes through, and no library is guessed. A value that changes between reads: the one value read is the one checked. `[MSQ-18]` |
| Rule option `sqlLibrary` | Once for each file, by `readOptions` in `before()` | The schema takes only the two names and no other key, so the host refuses another value. No option gives Kysely. A getter that throws passes through to the host. A value that changes takes effect for the next file only, so one file never mixes two libraries. `[MSQ-06]` |
| `SQL_GENERATED_NAMES` of the installed lint package | Once, by `exportOf`; each entry field once | Missing (an older package) gives the old rows; a broken entry is skipped. A getter or a proxy that throws ends in the `attempt` of `readLint`, which gives the empty list, as for `GENERATED_NAMES`. `[MT-09]` |
| Source code | As syntax, never run | A file that does not parse is left as it is |

**Syntax shapes.** "Probe" ran in the draft.

| # | Shape | Result and case |
|---|---|---|
| 1 Import | named, renamed, namespace, namespace of a subpath | rewrite, `[MSQ-36]`, probe |
| | type-only declaration, type-only specifier, alone or beside a value import | selects nothing, `[MSQ-49]`, probe |
| | same name from another module; look-alike package | nothing, `[MSQ-12]`, `[MSQ-38]`, probe |
| | client class by name from a subpath | #3763 |
| | `import()`, `require`, `import x = require()` of a driver | nothing: the rule reads static imports, as every migrate rule |
| 2 Shadowing | parameter, nested `var`, `enum`, namespace that hides the client | nothing, `[MSQ-37]`, probe |
| | a binding, parameter, global or type-only import named `transaction` | `fallbackTransaction`, `[MSQ-09]`, `[MSQ-34]`, probe; an inner scope elsewhere does not count |
| | a name that hides `use`, the context or `op` | `fallbackClient`, `[MSQ-48]`, probe |
| 3 Nesting | nested pair; twice in one statement; migrated outer call | `[MSQ-23]`, `[MSQ-24]`, `[MSQ-43]`, probe |
| | nested pair with one cast, wrapped, computed or unknown side | `[MSQ-45]`, `[MSQ-46]`, probe |
| 4 Type position | `typeof` in a type, `extends`, `implements`, type reference | nothing, `[MSQ-38]`, probe |
| 5 Wrappers | parentheses | rewrite, `[MSQ-39]`, probe |
| | `as`, `!`, `satisfies` on the client or the method; optional chain | `fallbackTransaction`, `[MSQ-39]`, probe |
| 6 Use | `X['X']` | read as `X.X`, `[MSQ-36]`, probe |
| | `sql['withTransaction']`, also with a template text | `fallbackTransaction`, `[MSQ-40]`, probe |
| | new name, `void`, a statement | `fallbackClient`, `[MSQ-11]`, `[MSQ-40]`, probe |
| | `let`, destructured, inline, callback, tag or import under a new name, export | `fallbackClient`, `[MSQ-41]`, probe |
| 7 Text | string, comment; a comment at each token gap; `return(sql).withTransaction` | `[MSQ-38]`, `[MK-02]`, `[MK-03]`, `[WJ-32]`, probe |
| 8 Second pass | own output; a file converted in part; an import that the generate stage moved to a library | `[MSQ-13]`, `[MSQ-35]`, `[MSQ-51]`, probe |
| 9 Empty | no argument, spread; no option; broken manifest | `[MSQ-09]`, `[MSQ-06]`, `[MSQ-18]` |
| 10 Types | the rule reads no types | cannot occur |
| Text of the file | byte order mark, CRLF, hidden import, parentheses | `[HOS-02]` to `[HOS-06]` on the site case, probe |
| No semicolons | a next line that starts with `(` or a backtick | the import line ends with `;`, and the call keeps its end, `[MSQ-30]`. Not probed |

**One place, one report.** `migrate-gen` can report the `yield*` around a client read, and rewrites it to `await use(X.X)` inside an op, which this rule follows. The nodes differ, and after the last pass only the report of this rule is left. `migrate-imports` skips driver packages.

**Interruptions:** none. The rule keeps no state between files, and the CLI adds no wait and no write.

**Near misses:** `@effect/sql-pgx` is no driver (`[MSQ-12]`); `withTransaction` of an object that is no client stays (`[MSQ-12]`), also when the object came from `fake.use(PgClient.PgClient)` (`[MSQ-48]`); an airlock of the other library is not ours (`[MSQ-22]`, `[MSQ-50]`); a type of a driver is no driver (`[MSQ-49]`).

## 🛠️ How (one PR closes this issue)

- [ ] RED: failing test commit for the criteria above
- [ ] GREEN: implementation without modifying frozen RED tests
- [ ] `pnpm check` passes locally and in CI
- [ ] Migration guide updated

**Backbone.** RED first commits the types and stubs of the blocks marked "RED". Run that shows it compiles with every caller: the Nx target `typecheck` of `lint`, `cli` and `tools-repo-checks`. RED does not register the rule: a registered rule needs its catalogue row, and a stub that throws would fail every codemod spec. No table in `src` that is built from a value needs all members of a widened union (searched for `Record<RuleName`, `Record<RuleID` and `Record<GeneratedModuleID`).

**Tags.** A new case fails on the stubs, or has `[regression]`. A `[regression]` case whose new value fails on the stubs loses the tag: `[MK-01]`, `[MN-01]`, `[names]` of `exports.spec.ts` and the order case of `catalogue-modules.spec.ts`. An edited case that stays green on the stubs gets the tag. `site-key-guard.spec.ts` runs its corpus when it loads, so the whole file fails until GREEN registers the rule; `hostile-variants.spec.ts` fails for the new site case only.

### packages/lint/test/sql-drivers.spec.ts (new)

- Who: RED; red review
- What: `[MSQ-01]` one row for each of the 12 packages, no duplicate. `[MSQ-02]` each row has the routes and `instead` of the plan table. `[MSQ-03]` the table is not empty, and is deeply frozen. `[MSQ-27]` `SQL_AIRLOCKS` names both airlocks and is frozen
- Where: `lint` tests
- When: RED, after the backbone
- Why: criteria 1, 2, 4; OS-04
- How: compare with literal rows; run the spec alone

### packages/lint/test/rules/migrate-sql.spec.ts (new)

- Who: RED; red review
- What:
  - `[MSQ-04]` a pg call is rewritten. `[MSQ-05]` the import is the Kysely airlock by default. `[MSQ-06]` with `sqlLibrary: 'drizzle'` it is Drizzle
  - `[MSQ-07]` mysql2 and sqlite-node are rewritten for Kysely; sqlite-node with Drizzle is `fallbackTransaction`
  - `[MSQ-08]` ClickHouse, and D1 with Kysely, each alone in a file, give one `fallbackDriver` at the import and no fix, also in a file that only builds a layer; the first code span is the driver and the message names `instead`
  - `[MSQ-09]` `pipe(sql.withTransaction)`, no argument, two arguments, a spread, a type argument, and a declared or foreign `transaction` give `fallbackTransaction`
  - `[MSQ-10]` a pending body gives `pendingInner`; in a nested pair both calls wait
  - `[MSQ-11]` a live client gives `fallbackClient` with dialect, module and package
  - `[MSQ-12]` no driver import, a shadowed client and a look-alike package give nothing
  - `[MSQ-13]` rewritten code gives no new fix, holds no `retry` call, and its only `retryOnError` is `false`
  - `[MSQ-21]` with the airlock import present (`.ts`, `.js`, no extension, an alias) there is no second import
  - `[MSQ-22]` a named import of the other airlock gives `fallbackTransaction`
  - `[MSQ-23]` libSQL with Kysely: both nested calls give `fallbackNested`, also inside a migrated call with the option or with `idempotent(body)`; pg inside mysql2 gives it too
  - `[MSQ-24]` a nested pg pair is rewritten with both libraries, a nested libSQL pair with Drizzle; the case runs the fixes to the end
  - `[MSQ-25]` pg and ClickHouse: a `SqlClient` call names `@effect/sql-clickhouse`, a `PgClient` call is rewritten; with pg and mysql2 a `SqlClient` call is rewritten
  - `[MSQ-28]` the output has the option and no new mark; the message names `retryOnError: false` and `idempotent`; a marked body keeps its one mark
  - `[MSQ-30]` the option is the second argument with a trailing comma, extra parentheses, a line comment, a body of several lines, and in code with no semicolons
  - `[MSQ-32]` for `main.ts` and `src/app.ts`, with both libraries: the import path, a present import, and a second run
  - `[MSQ-33]` a global `transaction` alone gives no report and no import
  - `[MSQ-34]` a global `transaction` beside a real call gives `fallbackTransaction` and no edit
  - `[MSQ-35]` two calls: the first pass writes one call and the import, the second pass the other call with one option and no import; the same for a file converted in part
  - `[MSQ-58]` the text in front of `retryOnError: false` is `/** ${compatMarker('transaction-no-retry')} */ `, once for each rewritten call; rewritten code gives no new edit
- Where: `lint` tests; harness `runRuleCases` on ESLint and oxlint
- When: RED
- Why: criteria 1, 2, 4 to 9; DL-54, DL-96, DL-121, DL-569
- How: import the rule from its module, because RED does not register it. Start from the stored probes. The expected option text of every case holds the marker

### packages/lint/test/rules/migrate-sql-shapes.spec.ts (new)

- Who: RED; red review
- What: `[MSQ-36]` import forms and `X['X']`. `[MSQ-37]` hidden client names. `[MSQ-38]` types, strings, comments. `[MSQ-39]` wrappers. `[MSQ-40]` uses of a client. `[MSQ-41]` reads that the rule does not follow. `[MSQ-43]` twice in one statement
- Where: `lint` tests; both hosts
- When: RED
- Why: criteria 1, 5, 6; the table "Syntax shapes"
- How: take the stored spec, with an id in each case name. A quiet case fails on the stub, because the stub throws

### packages/lint/test/rules/migrate-sql-bindings.spec.ts (new)

- Who: RED; red review
- What:
  - `[MSQ-45]` a nested pair with `sql['withTransaction']`, `sql!`, `(sql as Client)` or `(sql satisfies Client)`, inside and outside, for libSQL and for pg: the cast call gives `fallbackTransaction`, the plain one `fallbackNested` with the driver, and there is no edit
  - `[MSQ-46]` a plain call inside an inline client, an unknown client, `sql[key]`, `<namespace>.transaction` of our airlock and a second alias of it (the last two for libSQL): no edit
  - `[MSQ-47]` `ctx.use`, `{ use }`, `{ use: load }`, a renamed `op` and `core.op`: rewrite
  - `[MSQ-48]` `fake.use`, `fake[use]`, `ctx['use']`, `ctx?.use`, a local function `use`, a parameter `use` of a plain function, an inner parameter that hides `use`, a context that is written again, `op` of another module and a type-only `op`: `fallbackClient` at the tag, and the call stays
  - `[MSQ-49]` type-only pg with `SqlClient`, and type-only ClickHouse alone, in both spellings: nothing. A ClickHouse type beside pg, and `{ PgClient, type PgMigrator }`: rewrite for pg and no other report
  - `[MSQ-50]` the other airlock by namespace, side effect, another name, `export … from`, `export *` and a package path, in both directions: `fallbackTransaction` and no edit. A type-only import of it: rewrite
  - `[MSQ-51]` our airlock from `@sample/airlocks/kysely` and from `../libs/airlocks/src/kysely.ts`: rewrite with no second import
- Where: `lint` tests; both hosts
- When: RED
- Why: criteria 1, 2, 4, 6, 7; DL-56; the binding rule of `ai-sdlc/repository/knowledge/code.md`
- How: take the stored `migrate-sql-round6.spec.ts`, with an id in each case name and the marker in the option

### packages/cli/test/codemod-sql.spec.ts (new)

- Who: RED; red review
- What:
  - `[MSQ-14]` a project without Drizzle, `[MSQ-15]` with Drizzle, `[MSQ-16]` with both: the airlock and its import
  - `[MSQ-17]` `report.json` names a driver with no dialect and its replacement; a client named `Sql` still gives the driver as the key
  - `[MSQ-18]` `sqlLibraryOf`: four fields; missing, broken, `null`, array and `__proto__` give Kysely; a getter that throws passes its error on
  - `[MSQ-19]` the second run changes no file
  - `[MSQ-20]` the report row names the written airlock, in both directions, when another file already imports the other airlock
  - `[MSQ-26]` two transactions, one pending at first: both rewritten, one import
  - `[MSQ-29]` a nested pair: two options, one import, no mark in the file or in `idempotentMarks`
  - `[MSQ-31]` the text that `runCodemod` writes, before the repair loop, type-checks with the generated airlock, for both libraries
  - `[MSQ-42]` a file in the project root, both libraries, with and without the import, second run unchanged
  - `[MSQ-44]` a global `transaction` alone and beside a real call: no import, and the global call stays; the second also has a report row. A file converted in part: one option for each call and one import
  - `[MSQ-52]` a libSQL pair with one computed call: both calls stay, no import, a row names the driver
  - `[MSQ-53]` `fake.use(PgClient.PgClient)` that gives a queue: the queue call stays, no import, a row names the driver
  - `[MSQ-54]` a ClickHouse type beside pg: rewrite, no ClickHouse row, also on the second run
  - `[MSQ-55]` a file that loads the other airlock with a side-effect import, both directions: unchanged, with a row
  - `[MSQ-56]` a pnpm workspace with `libs/*`: the import is `@sample/airlocks/kysely`, the airlock is in `libs/airlocks/src/`, and the second run changes no file
  - `[MSQ-57]` two rewritten calls: two markers, two entries of `compatMarks` with id, file, line and `reportText`, and two warnings of `no-legacy-transaction-no-retry` from the `migrate-from-effect` preset; the same numbers after a second run
- Where: `cli` tests; `makeProject`, `linkWorkspace`, `loadRealPlugin`
- When: RED
- Why: criteria 1, 2, 4, 6, 7, 8, 9
- How: start from the stored probe. The fixture has a real `op` of `@better-effect/core`, no free `use` parameter. `[MSQ-31]` writes a small type declaration for `@effect/sql-pg` in the project and compiles it with the TypeScript API

### packages/lint/test/compat/table.spec.ts

- Who: RED; red review
- What: `transaction-no-retry` last in `PIECE_IDS`, in `EXPECTED_EMITTERS` and in `LANDED_EMITTER_IDS`; the title says nine pieces. Each case whose only `expect` is in a loop over `compatTable()` first checks that the table is not empty
- Where: `lint` tests
- When: RED
- Why: criterion 9; DL-236; changed-lint `local/no-loop-only-expect`
- How: `expect(compatTable()).not.toHaveLength(0);` as the first line of these cases

### packages/lint/test/support/site-cases-sql.ts (new)

- Who: RED; red review
- What: `SQL_CASES`, one case for `autoTransaction` with a pg client in a generator
- Where: `lint` test support
- When: RED
- Why: criterion 3; `[site-key-guard]`, `[HOS-01]`
- How: lines joined with `\n`, so that `[HOS-04]` runs

### packages/lint/test/support/site-cases.ts

- Who: RED; red review
- What: `...SQL_CASES` after `...LOGGING_TO_SERVICES_CASES`
- Where: `lint` test support
- When: with the file above
- Why: criterion 3
- How: one import, one spread

### packages/lint/test/site-keys.spec.ts

- Who: RED; red review
- What: `EXPECTED_MESSAGE_KEYS` gains `migrate-sql/autoTransaction` with `@effect/sql.withTransaction`, before `migrate-tagged-error/autoErrorTagRead`
- Where: `lint` tests
- When: RED
- Why: criterion 3; `[MS-05]`
- How: the list is sorted

### packages/lint/test/mapping-table.spec.ts

- Who: RED; red review
- What: `migrate-sql` in `RULE_IDS`; the known names also take `SQL_GENERATED_NAMES`
- Where: `lint` tests
- When: RED
- Why: criterion 3
- How: import the second list from `../src/mapping.ts`

### packages/lint/test/mapping-frozen.spec.ts

- Who: RED; red review
- What: `MAPPING_HASH_ON_MAIN` becomes `fdd864d3bded3fdf3ea98ba3033916d7efe5331a53e384d08804678a97e61bde`
- Where: `lint` tests
- When: RED
- Why: criterion 3; `[FM-08]`
- How: measured value. When main changes `MAPPING` first, measure again

### packages/lint/test/catalogue-modules.spec.ts

- Who: RED; red review
- What: `migrate-sql` last in `MIGRATE_IDS`; `migrate/sql.ts` last in `ROW_MODULES`
- Where: `lint` tests
- When: RED
- Why: criterion 3
- How: the order case loses `[regression]`

### packages/lint/test/catalogue.spec.ts

- Who: RED; red review
- What: `migrate-sql` in the migrate list, after `migrate-services`. The sizes 54, 59 and 90 stay. The case "every rule of the plugin has a row with messages" first checks `expect(registeredNames.length).toBeGreaterThan(0)`
- Where: `lint` tests
- When: RED
- Why: criterion 3; changed-lint `local/no-loop-only-expect` (new in #5147)
- How: the spec also passes without the id, so this only keeps the list complete

### packages/lint/test/exports.spec.ts

- Who: RED; red review
- What: `'migrate-sql': true` in `REGISTERED`; `SQL_GENERATED_NAMES` in the list that holds `GENERATED_NAMES`, the names that left the public entry
- Where: `lint` tests
- When: RED
- Why: criterion 3
- How: `REGISTERED` is typed by `RuleName`, so the backbone does not compile without it. `[names]` loses `[regression]`

### packages/lint/test/internal-entry.spec.ts

- Who: RED; red review
- What: `[IE-03]` lists `SQL_GENERATED_NAMES` after `PLUGIN_PREFIX`. The local `isRecord` goes; import it from `@better-effect/kernel/guards`
- Where: `lint` tests
- When: RED
- Why: criterion 3; changed-lint `local/no-shared-copy`
- How: the list is in the order of the module keys; the title covers the new name

### packages/lint/test/support/preset-members.ts

- Who: RED; red review
- What: `migrate-sql` in `MIGRATE_EXTRA`
- Where: `lint` test support
- When: RED
- Why: criterion 3
- How: after `migrate-services`

### packages/lint/test/presets-members.spec.ts

- Who: RED; red review
- What: `MIGRATE_EXTRA` 20 to 21; `migrate-from-effect` 80 to 81; the title says 18 migrate rules
- Where: `lint` tests
- When: RED
- Why: criterion 3
- How: three literals

### packages/lint/test/presets-oxlint.spec.ts

- Who: RED; red review
- What: `migrate-from-effect` 78 to 79. In `oxlintRuleIds`, the `.then` with `JSON.parse` becomes an `async` function that awaits the text
- Where: `lint` tests
- When: RED
- Why: criterion 3; changed-lint `kernel-boundary`
- How: `async function parsed(text: Promise<string>): Promise<unknown> { return JSON.parse(await text); }`, called inside the same `Promise.allSettled`

### packages/lint/test/eval-ban-presets.spec.ts

- Who: RED; red review
- What: `MIGRATE_OXLINT_ENTRIES` 78 to 79
- Where: `lint` tests
- When: RED
- Why: criterion 3; `[EV-04]`
- How: one literal

### packages/lint/test/borrowed-typescript-rules.spec.ts

- Who: RED; red review
- What: `['migrate-from-effect', 78]` becomes 79
- Where: `lint` tests
- When: RED
- Why: criterion 3; `[DL-166]`
- How: one literal

### packages/lint/test/migrate-separates-words.spec.ts

- Who: RED; red review
- What: `GLUED_BEFORE` gains `'migrate-sql': ['autoTransaction']`
- Where: `lint` tests
- When: RED
- Why: `return(sql).withTransaction(body)` must not become `returntransaction(…)`; `[WJ-32]`
- How: after `migrate-services`

### packages/lint/test/migrate-keeps-comments.spec.ts

- Who: RED; red review
- What: a `migrate-sql` fixture with a named import
- Where: `lint` tests
- When: RED
- Why: criterion 3; `[MK-01]` to `[MK-03]`
- How: after `migrate-services`

### packages/lint/test/migrate-named-output.spec.ts

- Who: RED; red review
- What: a `migrate-sql` fixture with `import * as Pg` and `mark: ''`
- Where: `lint` tests
- When: RED
- Why: criterion 3; `[MN-01]`, `[MN-03]`
- How: after `migrate-services`

### packages/lint/test/rules/migrate-bare-member.spec.ts

- Who: RED; red review
- What: the filter of `rows` gains `!entry.module.startsWith('@effect/')`
- Where: `lint` tests
- When: RED
- Why: the spec builds `import { <module> } from 'effect'` from each row. `@effect/sql` is a package and no export of `effect`, so that text does not parse. Without the filter `[BMU-01]`, `[BMU-10]`, `[BMU-31]` and `[BMU-3760-1]` fail
- How: the cases and their tags stay

### packages/cli/test/mapping-table.spec.ts

- Who: RED; red review
- What: `[MT-26]` expects the entries of `GENERATED_NAMES`, then of `SQL_GENERATED_NAMES`
- Where: `cli` tests
- When: RED
- Why: `[MSQ-20]`
- How: import both from the internal entry. The list is empty in RED, so the case gets `[regression]`

### packages/cli/test/mapping-table-fallbacks.spec.ts

- Who: RED; red review
- What: `[MT-09]` both lists are read in order, a broken SQL entry is skipped, a package with no `SQL_GENERATED_NAMES` gives the old rows, and a getter that throws gives the empty list
- Where: `cli` tests
- When: RED
- Why: hostile input
- How: `loadersWith` with a fake package

### packages/tools/repo-checks/test/lint-config/root-coverage.spec.ts

- Who: RED; red review
- What: `migrate-sql` in `MIGRATE_OXLINT`. The local `isRecord` goes; import it from `@better-effect/kernel/guards`
- Where: `tools-repo-checks` tests
- When: RED
- Why: criterion 3; `[RCV-02]`, `[RCV-08]`; changed-lint `local/no-shared-copy`
- How: after `migrate-services`

### packages/tools/repo-checks/test/lint/upgrade-names-repo.spec.ts

- Who: RED; red review
- What: `[UPN-02]` compares the helper rows with `GENERATED_NAMES` and `SQL_GENERATED_NAMES`
- Where: `tools-repo-checks` tests
- When: RED
- Why: S-codemod-19; `[UPN-04]` fails until the document has the rows
- How: the list is empty in RED, so `[UPN-02]` gets `[regression]`

### tools/scripts/test/fixtures/changed-lint-baseline.json

- Who: RED; red review
- What: the line `"@better-effect/migrate-sql": "ed69d1d594309d2d",` after `"@better-effect/migrate-services"`
- Where: a frozen fixture; it is in the `red-files` block
- When: RED
- Why: criterion 3; `[CLB-1]`
- How: measured value

### packages/lint/src/mapping/sql-drivers.ts (new)

- Who: RED types and empty tables; GREEN the data
- What: RED `SQLLibrary`, `SQLRoute`, `SQLDriver`, `SQL_DRIVERS` empty, `SQL_AIRLOCKS` typed as `Partial`. GREEN the 12 rows, both airlocks and the final type
- Where: `lint` source; imports `deepFreeze` and `GeneratedModuleID`
- When: backbone, then GREEN
- Why: criteria 1, 2, 4, 7; EA-11
- How: data only, no branch for a driver

### packages/lint/src/rules/migrate-sql.ts (new)

- Who: RED stub; GREEN the rule
- What: `migrateSQLRule`. RED: a `Program` visitor that calls `notImplemented()`. GREEN: options, schema, and `findingsOf` at `Program:exit`
- Where: `lint` source; `defineYagniRule`, `readOptions`
- When: backbone, then GREEN
- Why: criteria 1, 2, 4 to 9
- How: read the option in `before()`

### packages/cli/src/sql-library.ts (new)

- Who: RED stubs; GREEN the functions
- What: `SQLLibrary`, `sqlLibraryOf(manifest: unknown): SQLLibrary`, `isOtherAirlock(module: string, library: SQLLibrary): boolean`
- Where: `cli` source; imports nothing from `lint`
- When: backbone, then GREEN
- Why: criteria 1, 4; `[MSQ-18]`, `[MSQ-20]`
- How: `isRecord` of `@better-effect/kernel/guards` and `Object.hasOwn`

### packages/lint/src/mapping/entry-types.ts

- Who: RED; red review
- What: `'migrate-sql'` in `RuleID`; both airlocks in `GeneratedModuleID`
- Where: `lint` source, types only
- When: backbone
- Why: criteria 1, 4
- How: add the members at the end

### packages/lint/src/types.ts

- Who: RED; red review
- What: `'migrate-sql'` in `RuleName`, after `'migrate-services'`
- Where: `lint` source, types only
- When: backbone
- Why: criterion 1
- How: one line

### packages/lint/src/mapping.ts

- Who: RED, then GREEN
- What: RED `SQL_GENERATED_NAMES` empty, and the doc blocks of `GENERATED_NAMES`, `MAPPING` and `MAPPING_HASH` go. GREEN the two rows of `transaction`, and `...SQL_SEED_ENTRIES` right after `...SEED_ENTRIES` in `MAPPING`
- Where: `lint` source
- When: backbone, then GREEN
- Why: criteria 1, 4; changed-lint `see-link-resolves`: the three names left the public entry, and their pages do not exist
- How: this place gives the measured hash, and `seed.ts` does not change. `SQL_GENERATED_NAMES` gets no doc block and no Examples section: it is an export of the internal entry only, like `GENERATED_NAMES`, and has no API page

### packages/lint/src/internal/index.ts

- Who: RED; red review
- What: exports `SQL_GENERATED_NAMES` with the other names of `../mapping.ts`
- Where: `lint` internal entry, not `lint.plugin.ts`
- When: backbone
- Why: `[MSQ-20]`, `[IE-03]`
- How: one name

### .changeset/lint-migrate-sql.md (new)

- Who: RED; red review
- What: `patch` for `@better-effect/lint` and `@better-effect/cli`
- Where: changesets
- When: RED, with the API report
- Why: the public unions change
- How: one sentence for a user

### packages/lint/src/compat/table.ts

- Who: GREEN; code review
- What: the row `transaction-no-retry` of the Design, after `unbounded-retry`
- Where: `lint` source
- When: before the rule
- Why: criterion 9; DL-121, DL-236
- How: word for word; the message is one sentence and names `idempotent(body)` before the removal

### packages/lint/src/rules/migrate-sql/clients.ts (new)

- Who: GREEN; code review
- What: `driverImportsOf` and `clientsOf`: the drivers that the file loads, the clients that the rule follows with their uses, and the reads that it does not follow. `loadsModule` tells a value import from a type-only one. `isContextUse` proves the `use` of an op context
- Where: `lint` source
- When: after the freeze
- Why: criteria 1, 2, 5; the Design parts "The drivers of a file" and "The clients"
- How: names by binding (`resolvesToImport`, `visibleVariable`, `importedCoreMemberOf`), never by spelling

### packages/lint/src/rules/migrate-sql/airlock-imports.ts (new)

- Who: GREEN; code review
- What: `airlockImportsOf(file, program, library)`: the local names and namespaces of our airlock, and whether the file loads the other one
- Where: `lint` source; imports `loadsModule`
- When: after `clients.ts`
- Why: criteria 4, 6, 7; the Design part "Two separate questions about airlock imports"
- How: one test of the module path for both questions

### packages/lint/src/rules/migrate-sql/transaction-calls.ts (new)

- Who: GREEN; code review
- What: `findingsOf(context, program, library)`: every call that can be a transaction, the messages, the check of the name, the nested groups and the fix with the marked option
- Where: `lint` source; `projectRelativePath`, `relativeModuleSpecifier`, `generatedImportStyle`, `importLineEdit`, `hasPendingInnerUse`, `visibleVariable`, `markCompat`
- When: after `airlock-imports.ts`
- Why: criteria 1, 2, 4, 6 to 9
- How: collect and group first, then decide. Split the long function of the draft into small ones; the draft is a guide and no text to copy

### packages/lint/src/mapping/seed-sql-entries.ts (new)

- Who: GREEN; code review
- What: `SQL_SEED_ENTRIES` with the one row of the Design
- Where: `lint` source
- When: before `mapping.ts`
- Why: criterion 1; `[FM-08]`
- How: word for word

### packages/lint/src/mapping/seed-build.ts

- Who: GREEN; code review
- What: the rule metadata of the Design, after `migrate-schema`
- Where: `lint` source
- When: with the row
- Why: criterion 1; DV-14
- How: word for word

### packages/lint/src/mapping/site-keys.ts

- Who: GREEN; code review
- What: the key of `autoTransaction`. The doc blocks of `MESSAGE_KEYS` and `MESSAGE_KEY_WINS` go
- Where: `lint` source
- When: with the row
- Why: `[MS-05]`; changed-lint `see-link-resolves`, as in `mapping.ts`
- How: after `migrate-services/autoManagedRuntime`

### packages/lint/src/catalogue/rows/migrate/sql.ts (new)

- Who: GREEN; code review
- What: `SQL_ROWS`, one row with the six messages
- Where: `lint` source; `migrate` of `../factory.ts`
- When: before the registration
- Why: criteria 2, 8; PC-050
- How: the texts of the stored draft: `catalogue.spec.ts` and `catalogue-fix-format-repo.spec.ts` passed with them

### packages/lint/src/catalogue/rows.ts

- Who: GREEN; code review
- What: `...SQL_ROWS` after `...SCHEMA_ROWS`
- Where: `lint` source
- When: with the row
- Why: criterion 3
- How: the row stays last of the migrate rows

### packages/lint/src/rules/index.ts

- Who: GREEN; code review
- What: `'migrate-sql': migrateSQLRule` after `'migrate-services'`
- Where: `lint` source
- When: with the catalogue row
- Why: criterion 1
- How: the registry adds `keepingComments`

### packages/cli/src/mapping-table.ts

- Who: GREEN; code review
- What: `generatedNamesOf` reads `GENERATED_NAMES`, then `SQL_GENERATED_NAMES`
- Where: `cli` source
- When: after the lint tables
- Why: `[MSQ-20]`, `[MT-09]`, `[MT-26]`
- How: the same checks for each entry

### packages/cli/src/upgrade/pipeline.ts

- Who: GREEN; code review
- What: calls `sqlLibraryOf(preflighted.project.packageJSON)` once; passes the value to `codemodStage` and `reportStage`
- Where: `cli` source
- When: after `sql-library.ts`
- Why: criteria 1, 4
- How: `ruleOptions: { 'migrate-sql': { sqlLibrary } }`

### packages/cli/src/upgrade/report-stage.ts

- Who: GREEN; code review
- What: `ReportInputs.sqlLibrary`; `buildRunReport` drops the names of the other airlock
- Where: `cli` source; the pipeline is the only caller
- When: with the pipeline
- Why: `[MSQ-20]`
- How: `!isOtherAirlock(entry.module, inputs.sqlLibrary)` in the filter of `emittedNames`

### docs/migration/effect-to-better-effect.md

- Who: GREEN; code review
- What: `### rule-migrate-sql`, between `rule-migrate-services` and `rule-migrate-tagged-error`: the rewrite, the nested case, why the option and its marker are written, how to turn the retry on, an airlock file from an older CLI, a nested call through another function with libSQL
- Where: the guide
- When: with the registration
- Why: criteria 8, 9; `[MG-03]` to `[MG-06]`, `[MG-16]`
- How: links to "Savepoints" and "Retry" of `docs/migration/sql-transaction-airlocks.md`

### docs/specs/api-spec-all.md

- Who: GREEN; code review
- What: S-codemod-19: the rows ``| `transaction` | generated helper | `airlocks/kysely.ts` |`` and ``| `transaction` | generated helper | `airlocks/drizzle.ts` |``; the text says that a `generated helper` is an entry of `GENERATED_NAMES` or `SQL_GENERATED_NAMES`, that the table lists every entry of both, and that the project's library decides which `transaction` is written. The sentence on the exports that it does not list says "the other exports of the airlocks"
- Where: the master of the API specs
- When: with the mapping row
- Why: `[UPN-02]`, `[UPN-04]`
- How: the rows go after the row of `MigratedLogger`

### packages/lint/etc/lint.api.md

- Who: the director runs the generator; the reviews read the diff
- What: the three widened unions
- Where: generated
- When: RED; again in GREEN when it changes
- Why: criterion 3
- How: the Nx target `api-report-write`, no hand edit

### packages/lint/docs/rule-id.md

- Who: the director; the reviews
- What: the new member of `RuleID`
- Where: generated
- When: RED
- Why: `[DP-15]`, `[DP-26]`
- How: `pnpm nx run tools:doc-pages`

### packages/lint/docs/rule-name.md

- Who: the director; the reviews
- What: the new member of `RuleName`
- Where: generated
- When: RED
- Why: `[DP-15]`, `[DP-26]`
- How: the same generator

### packages/lint/docs/generated-module-id.md

- Who: the director; the reviews
- What: the two new members of `GeneratedModuleID`
- Where: generated
- When: RED
- Why: `[DP-15]`, `[DP-26]`
- How: the same generator

### packages/lint/presets/oxlint/migrate-from-effect.json

- Who: the director; the reviews
- What: the new rule
- Where: generated
- When: GREEN, after the registration
- Why: `[presets]`, `[TN-10]`, `[EV-04]`
- How: the preset generator of `ai-sdlc/repository/knowledge/checks.md`

### .oxlintrc.json

- Who: the director; the reviews
- What: the new rule
- Where: generated
- When: GREEN, after the registration
- Why: `[RC-09]`, `[RC-23]`, `[RCV-08]`
- How: `pnpm run gen:lint-config`

### docs/rules/lint-rules.md

- Who: the director; the reviews
- What: the section `migrate-sql`
- Where: generated
- When: GREEN, after the catalogue row
- Why: `[RP-06]`, `[RP-08]`, `[CDR-16]`
- How: the Nx target `rules-page`

### docs/agent-guide/llms-migration.txt

- Who: the director; the reviews
- What: the new guide section and mapping row
- Where: generated
- When: GREEN, after the guide
- Why: `[MG-03]`, `[MG-16]`
- How: the Nx target `migration-guide`

**Readers that stay green**

- `packages/lint/src/mapping/seed.ts`: not changed, because `mapping.ts` adds the new rows.
- `packages/lint/src/rules/migrate-imports/`, `packages/lint/test/mapping-generated.spec.ts`, `packages/lint/test/mapping-phase3.spec.ts`: read `GENERATED_NAMES`, which does not change; the new row is `auto` and has a real group.
- `packages/lint/test/hostile-variants.spec.ts`, `packages/lint/test/site-key-guard.spec.ts`: read the site cases; green with the new one.
- `packages/lint/test/preset-tiers.spec.ts`, `packages/lint/test/presets.spec.ts`: compare the generated preset; green after the generator.
- `packages/tools/repo-checks/test/lint-config/repo-scopes.spec.ts`, `packages/tools/repo-checks/test/lint-config/repo-config-resolved.spec.ts`, `packages/tools/repo-checks/test/lint/catalogue-define-row-repo.spec.ts`: compare generated files; green after the generators.
- `docs/migration/exports/`: no page changes; `render-export-migration.spec.ts` passed with the new row.
- `packages/kit/src/`: the public names do not change; `kit-reexports.spec.ts` passed.
- `packages/cli/src/generate.ts`, `packages/cli/src/types.ts` and the template specs: already hold both airlocks, and the generate stage moves the import of any airlock (#4354).
- `packages/lint/src/rules/no-unsafe-transient.ts`: reads `retryOnError` only on `airlock` and `retry`.

**Size:** about 900 added lines without specs and generated files. This is an estimate.

**Unconverted files:** `changed-lint` on 32 existing files of this plan gave 9 findings on this Base: `packages/lint/src/mapping.ts` 3, `packages/lint/src/mapping/site-keys.ts` 2, and 1 each in `catalogue.spec.ts`, `internal-entry.spec.ts`, `presets-oxlint.spec.ts` and `root-coverage.spec.ts`. The blocks above fix all 9. Not measured: `packages/lint/src/compat/table.ts` and `packages/lint/test/compat/table.spec.ts`, which this round added; by reading, the spec has cases with an `expect` only in a loop, and its block fixes them.

**Measurements**

All runs are of the director, with a throwaway patch. The code, the probe specs and the table of the older runs are in the [stored draft]({{url:0}}). It replaces the rule files of the [round 5 draft](https://github.com/better-effect/effect/issues/449#issuecomment-8163722800).

- On this Base: `migrate-sql-round6.spec.ts` 146 cases, `migrate-sql-shapes.spec.ts` 80, `codemod-sql-round6.spec.ts` 9, `catalogue` 16, `catalogue-fix-format-repo` 6: 0 failed. With their pins not edited, `mapping-frozen` failed only `[FM-08]` and `changed-lint-baseline` only `[CLB-1]`; each printed the planned value.
- On `6a062344`, not run again: the full `test` targets of `lint`, `cli` and `tools-repo-checks`, and the shared specs with a site case.
- Not measured: the marker in the option, the new table row, the report entry and the warning, because #347 and #1471 are not merged; the type check of the draft; `[MSQ-31]`; a second `upgrade` run; and the other test groups of `tools`. A pinned value there that this plan does not name is a plan gap.
- When #347 and #1471 are merged, a plan round measures again: the preset sizes (the row adds one more warning rule to `migrate-from-effect`), the lists of rule names, the lint digests, and the files that the generator of #1471 writes for a new row. It adds a block for each of those files.
- No spec or document on this Base uses the prefix `MSQ` or the id `transaction-no-retry`. The ids `[MSQ-59]` and higher are free.
- Kysely and Drizzle are not installed here, so no savepoint ran against a real driver. The `savepoints` values come from the conversion documents.

## 📐 Standards and patterns

- EA-09 Anti-corruption layer: migrated code calls the generated airlock
- EA-03: one table row gives the marker, the report text and the warning
- PC-112 Native first: map to proven libraries and their dialects
- PC-050 Diagnostics help the developer: each form with no rewrite is a report row with a reason and a next step
- PC-053: the hostile-input table
- PC-004: the compat option has a marker and says how to remove it
- EA-11 Illegal states unrepresentable: `SQLLibrary` is a closed union
- Always: ST-21 Issues · ST-22 Conventional Commits · ST-46 Clean room · EA-01 KISS · PC-121 meaningful names

## 🔍 Code review

- Review every modified file as a whole against G8 (boy scout rule).
- Riskiest part: a wrong client match. A `withTransaction` of another object must stay, and a `SqlClient` call in a file with several drivers must not take the route of one of them. The same holds for a nested pair of two drivers.
- A group is complete before any fix is decided: no form of a second call may be left out of it.
- `use` counts only when its binding is the context of an op.
- The import is written only with a rewrite, and never when the file reads a global `transaction` or loads the other airlock.
- The rule has no branch for one driver or one library.
- DL-54, DL-56 and DL-96: no path of the rule writes `transaction(body)` alone, and none writes an `idempotent` mark. DL-121: none writes the option without its marker.

## ⚠️ Caveats and rollback

- After this slice, a transaction body can still use the old SQL client. That code does not compile until #3715 lands or a person rewrites it. `fallbackClient` lists each place, and the old driver package stays in `package.json` while it is imported.
- Layers of a driver with a route, such as `PgClient.layer(…)`, get no report here: #3715.
- An app that already has an airlock file from an older CLI keeps it, because `generateModules` never overwrites a file. The rewritten call does not compile with it. The guide says to delete the file and run the migration again, or to add the form by hand.
- A nested transaction is seen only when one call is written inside the body of the other. Through another function or file it still works with a dialect that has savepoints. With libSQL and Kysely it is a defect at run time that says so.
- A module of the user whose path ends in `airlocks/kysely` or `airlocks/drizzle` counts as the airlock.
- A file with two drivers can hold a `transaction` for each. Both read `db` from the deps; #3715 decides how such a file gets two handles. This plan refuses only the nested pair.
- Only the `package.json` of the upgraded folder is read. A workspace root that holds `drizzle-orm` is not seen.
- A project that adds Drizzle after a first migration has files with the Kysely airlock. A new `withTransaction` in such a file gets a report row.
- Undo: git revert, then review the generated imports.

## 🔗 Dependencies

**Depends on:**

- #347: `markCompat`, which writes the marker, and `compatMarks` of the report, which lists it (criterion 9).
- #1471: the generator that makes the migrate-preset warning from the table row (criterion 9).

#4759, #419, #420, #2253 and #3866 are closed: both airlocks on Base take `{ retryOnError: false }`.

**Spec / Decision:** D-57, DL-05, DL-54, DL-56, DL-96, DL-121, DL-169, DL-236, DL-569, DV-14, RP-02, MG-26, MG-27, OS-04, S-codemod-19, S-kysely-03, S-kysely-05, Q-MIG-02 (closed), Q-MIG-03 (closed), Q-MIG-20 (closed)

## 📎 Drive sources (8 statements)

Offset = 0-based character index into the Drive doc text export (`text/plain`, a leading BOM counts as char 0); search the quote in the doc to jump there. Line = 1-based line in that export.

| Drive doc | Heading | Offset | Line | Status | Ids | Quote |
|---|---|---|---|---|---|---|
| [Migration from Effect - fully automatic part 3 of 8 (2.1 Gui](https://docs.google.com/document/d/1QTky9w95zmrUoNvHRsrmUXLq5yHpneQubiOgnbk41zY/edit) | 2.1 | 12770 | 37 | decided | MG-26,Q-MIG-03,OS-04 | \| MG-26 \| recipe: SQL (was adapter-sql) · guided \| 37 \| Statement helpers, schema-bound queries, per-drive |
| [Migration from Effect - fully automatic part 3 of 8 (2.1 Gui](https://docs.google.com/document/d/1QTky9w95zmrUoNvHRsrmUXLq5yHpneQubiOgnbk41zY/edit) | 2.1 | 13424 | 38 | decided | MG-27,Q-C29-01,Q-C28-01,DL-05,Q-MIG-02,Q | \| MG-27 \| recipe: SQL (was adapter-sql) · manual \| 41 \| Client, statement and transaction types (36); pack |
| [Migration from Effect - fully automatic part 3 of 8 (2.1 Gui](https://docs.google.com/document/d/1QTky9w95zmrUoNvHRsrmUXLq5yHpneQubiOgnbk41zY/edit) | 2.2 Open rows | 25793 | 103 | decided | D-57,DL-05,Q-MIG-02 | \| D-57 \| SQL integrations \| 2 \| a: `transaction`, `query`, `toDbFailure`. **Form decided (DL-05):** genera |
| [Migration from Effect - fully automatic part 4 of 8 (2.3 Out](https://docs.google.com/document/d/11c3u89MnJDxMrCAXwWpffeowu8unM8XS-yUSLfY3gJE/edit) | 2.3 | 2066 | 18 | decided | OS-04,C36,Q-C37-01,DL-36 | \| OS-04 \| SQL drivers (pg 156, mssql 15, sql 13, clickhouse 8, sqlite-wasm 6, sqlite-react-native 5, pglite  |
| [Migration from Effect - fully automatic part 4 of 8 (2.3 Out](https://docs.google.com/document/d/11c3u89MnJDxMrCAXwWpffeowu8unM8XS-yUSLfY3gJE/edit) | 2.3 | 3394 | 20 | decided | OS-06,N-C09-02 | \| OS-06 \| Cluster, entities and workflows (cluster 163, workflow 53, 6 doc rows) \| 222 \| Not handled \| Du |
| [Migration from Effect - fully automatic part 4 of 8 (2.3 Out](https://docs.google.com/document/d/11c3u89MnJDxMrCAXwWpffeowu8unM8XS-yUSLfY3gJE/edit) | 2.3 | 5964 | 27 | decided | OS-13 | \| OS-13 \| Event log and sync (83) \| 83 \| Not handled \| F3: generated append-only event log over the SQL d |
| [Migration from Effect - fully automatic part 4 of 8 (2.3 Out](https://docs.google.com/document/d/11c3u89MnJDxMrCAXwWpffeowu8unM8XS-yUSLfY3gJE/edit) | 2.3 | 7388 | 33 | decided | OS-19,D-23,C25 | \| OS-19 \| Persistence (26) \| 26 \| Not handled \| Key-value → `Kv` port with `keyv` (**D-23 a**); persisted |
| [Recipes plan (DL-05, airlocks) part 2 of 3](https://docs.google.com/document/d/1XY01IzdYIOEDMTBGS4a2h8op8gv-S36_kYwI8_MrwZ8/edit) | 4. Migration | 21963 | 149 | decided | MG-26,MG-27,Q-MIG-02,Q-P3-19 | \| MG-26 (37), MG-27 (41) adapter-sql \| generated `airlocks/<driver>.ts`, `airlocks/sql.ts` (already) \| cita |

## 📝 Links

Epic #242 · task ids from the earlier plan are in the Drive archive `ai-plans-2026-12-01-handoff.tgz`.
