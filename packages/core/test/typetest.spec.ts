/*
# core/typetest

Source: T-151, rewritten by T-626 (phase 3, wave P3-A). No ledger rows. Driven by docs/architecture/phase2/core.typetest.ts (sections 1 to 14, 38 expected-error lines), core.d.ts, core.md (compile-time guarantees), DL-02, D-36, Q-API-core-07, BP-02, BP-03, BP-04.
Phase 3 notes (T-626): `run` returns `Promise<Result<A, E>>` and never rejects (DL-27, QS-29, DV-01); `runOrThrow` and `OpFailure` are gone, `fromPromise` is replaced by `airlock` (DL-29, CC-17); `Result` is a flat union of four kinds checked by an exhaustive switch (DV-02), the defect kind carries `defect` and there is one `Result` type, `Outcome` is gone (DL-62); `Clock.sleep(ms, options?)` takes `{ signal }` (DL-25, V-01); `scope`, `spawn`, `Task` and the scope type checks (old section 10) belong to wave B and move to the scope unit (T-643). Flags: Q-RP-01 the airlock union is checked by assignment to an annotation. Sections that keep their text are unchanged from phase 2; changed or new sections carry @phase3. Calling an op directly still gives `Promise<Result<A, E>>` (internal protocol); only `run` and `settle` give outcomes.
Tags: `@typetest:<n>` per section of the fixture file. Decisions: `@D-36` (AnyOp without any, no brand), `@core-A10`.
How RED-SPEC checks this: the fixture file `packages/core/test/typetest.ts` (adapted: imports from `../src/index.ts`, `AnyOp = Op<unknown, unknown, never>`, no `any`, no non-null assertion) is compiled by the type checker with the repo's strict flags; the spec spawns the compiler and asserts exit code 0 and an empty diagnostics list. Each line marked as an expected error must still be an error: when it stops being one the compiler reports an unused-directive error and the spec fails. The unit may be green on arrival (see task); a fix-only GREEN then adjusts signatures.
Fixture vocabulary: User { id, admin }, Db, Cache, Conn; failures NotFound { id }, DbError { cause }, Forbidden; ops loadUser(id) (errors NotFound or DbError, deps db) and adminPage(id) (adds Forbidden, returns { user, at }). `expectType<T>()(value)` is the exact-equality helper.

```gherkin
@core @typetest
Feature: core/typetest
  As a library maintainer
  I want the declared errors, deps and shapes of every core function pinned by compile-time fixtures
  so that a signature change that weakens a guarantee fails the build.

  @typetest:0 @D-36 @core-A10
  Scenario: the fixture file compiles clean under the strict flags
    Given the adapted fixture file with every expected-error directive in place
    When the type checker runs with strict, erasable-syntax-only, target es2024, libs es2024 and esnext.disposable
    Then it exits 0 with no diagnostics
    And the file contains no "any" type, no non-null assertion, no "import *" and no "export *"

  @typetest:1 @D-29
  Scenario: NamedError classes have literal tags, typed fields and read-only fields
    Given class NotFound extends NamedError("NotFound")<{ id: string }> and class Forbidden extends NamedError("Forbidden")
    Then new NotFound({ id: "42" }).name and .name have the exact type "NotFound" and .id has type string
    And an instance is assignable to Error
    And new Forbidden() with no argument is accepted
    And these are compile errors:
      | statement                                                    | why                                 |
      | new NotFound()                                               | fields are required when declared   |
      | new NotFound({ id: 42 })                                     | wrong field type                    |
      | e.id = "43" on an instance                                   | fields are read-only                |
      | const w: Forbidden = new Other() with Other from NamedError("Other") | different tag, same shape      |

  @typetest:2 @D-36 @Q-API-core-07
  Scenario: op shape, inference of value, errors and deps, and the plain function shape
    Then loadUser("1") has exactly the type Op<User, NotFound | DbError, { db: Db }>
    And adminPage("1") has exactly Op<{ user: User; at: number }, NotFound | DbError | Forbidden, { db: Db }>
    And ValueOf, ErrorOf and Deps of loadUser's type are User, NotFound | DbError and { db: Db }
    And op('typetest-42')(async ({ now }) => now()) has exactly Op<number, never, {}>
    And a hand written async function returning { kind: 'ok', value: 1 } is assignable to Op<number, never, {}>
    And calling loadUser("1")({ db }) gives Promise<Result<User, NotFound | DbError>> and a context object as second argument is accepted
    And passing an AbortSignal directly as the second argument is a compile error (the old call shape is gone)

  @typetest:3 @D-30
  Scenario: declared errors are checked for fail and use
    Then fail(new Forbidden()) in an op that declares only NotFound is a compile error
    And fail(anything) in an op with no declared errors is a compile error (the parameter type is never)
    And use(loadUser("1")) in an op that declares only NotFound is a compile error
    And use(loadUser("1")) in an op that declares no errors is a compile error
    And use(loadUser("1")) in an op that declares NotFound | DbError | Forbidden compiles and the awaited value has the exact type User

  @typetest:4 @D-36
  Scenario: declared deps are checked for use and in the body
    Then use(loadUser("1")) in an op without db in its deps is a compile error
    And use of an op that needs cache in an op whose deps only hold db is a compile error
    And a parent that declares a superset { db, cache } may use an op that needs only cache
    And reading deps.cache in an op that declared only db is a compile error
    And use(loadUser("1")) in an op whose deps declare db as a string is a compile error

  @typetest:5 @D-36 @Q-API-core-07 @DL-27 @DV-01 @QS-29 @CF-01 @phase3
  Scenario: run returns a promise of the outcome and checks its arguments
    Then run(adminPage("42"), { db }, { signal }) has the exact type Promise of Result<{ user: User; at: number }, NotFound | DbError | Forbidden>
    And there is no overload of run that returns the bare value A and no overload that returns Result
    And on the ok branch value has that exact type, on the failure branch error is NotFound | DbError | Forbidden, on the defect branch defect is unknown and on the aborted branch reason is unknown
    And these are compile errors:
      | statement                                       | why                                 |
      | run(adminPage("42"))                            | deps required when declared         |
      | run(adminPage("42"), {})                        | required dep missing                |
      | run(adminPage("42"), { db: "postgres://" })     | dep of wrong type                   |
      | run(adminPage("42"), { db }, { clok: clock })   | unknown context field               |
    And run(op('typetest-74')(async () => 1)) with no deps compiles and has type Promise of Result<number, never>
    And run with deps {} and a context holding only random compiles
    And passing an object variable with extra keys as deps compiles
    And a Clock with now, sleep(ms, options?) and monotonic and a RunContext with clock and random are assignable

  @typetest:5 @DL-27 @CF-02 @DL-62 @phase3
  Scenario: the removed runners are not part of the entry
    Then a fixture line that imports runOrThrow or OpFailure from the entry is a compile error (no such export)
    And a fixture line that imports fromPromise from the entry is a compile error
    And a fixture line that imports the type Outcome from the entry is a compile error (one `Result` type, DL-62)
    And the entry's declared exports include airlock

  @typetest:5 @DV-02 @DL-27 @phase3
  Scenario: a switch over the four outcome kinds is exhaustive and three cases are not
    Given o of type Result<number, NotFound> obtained from await run(op)
    Then a switch (o.kind) with cases "ok", "failure", "defect" and "aborted" and a default that assigns o to a variable of type never compiles
    And the same switch with only three of the four cases makes the never assignment a compile error
    And inside case "failure" the field error has the type NotFound and errors has the type readonly unknown[] | undefined
    And inside case "defect" the field error has the type unknown
    And inside case "aborted" the field reason has the type unknown
    And reading o.error before narrowing is a compile error, because the "ok" and "aborted" kinds have no error field

  @typetest:5 @DL-25 @V-01 @CF-07 @phase3
  Scenario: Clock.sleep takes the signal inside an options object
    Then a clock { now: () => 0, sleep: (ms, options) => Promise.resolve() } is assignable to Clock and options is typed SleepOptions | undefined
    And a clock whose sleep is (ms: number, signal?: AbortSignal) => Promise<void> is not assignable to Clock
    And SleepOptions has a signal of type AbortSignal | null | undefined

  @typetest:6
  Scenario: Result is a plain data union that narrows
    Then ok(42) has the exact type { readonly ok: true; readonly value: number }
    And err("boom") has the exact type { readonly ok: false; readonly error: string }
    And after checking r.kind === 'ok' the value is number and the else branch has error string
    And reading r.value before narrowing is a compile error

  @typetest:7 @Q-API-core-01 @D-37
  Scenario: recover, orElse, map, mapError and tap compute exact types
    Then recover(adminPage("42"), { Forbidden: () => "/login" as const }) has exactly Op<{ user: User; at: number } | "/login", NotFound | DbError, { db: Db }>
    And recovering every tag makes the failures exactly never
    And a handler argument is narrowed to its own class
    And a handler that returns an op adds that op's failures and deps to the result
    And orElse with a handler returning undefined has exactly Op<User | undefined, never, { db: Db }>
    And map to u.id gives value string, mapError to e.name gives failures "NotFound" | "DbError", tap keeps all three type arguments
    And these are compile errors:
      | statement                                                            | why                                  |
      | recover(adminPage("42"), { Missing: () => 0 })                       | not a tag of the failures            |
      | recover(adminPage("42"), { Forbidden: () => 0, TimeoutLimitError: () => 0 })   | TimeoutLimitError cannot occur here            |
      | use(recover(adminPage("42"), { Forbidden: () => 1, NotFound: () => 2 })) in an op that declares no errors | DbError still possible |

  @typetest:8 @D-36
  Scenario: provide narrows the deps and rejects wrong types
    Given needsBoth with deps { db: Db; cache: Cache }
    Then provide(needsBoth, { db }) has exactly Op<number, never, Omit<{ db: Db; cache: Cache }, "db">>
    And run of it with { cache } compiles
    And run of it with {} or with no deps is a compile error
    And run(provide(needsBoth, { db, cache })) with no deps compiles
    And provide(needsBoth, { db: 1 }) is a compile error

  @typetest:9 @D-01 @D-02
  Scenario: settle, asResult and shield types and misuse
    Then settle(loadUser("1")) has exactly Op<Result<User, NotFound | DbError>, never, { db: Db }>
    And in an op that declares no errors, a switch over o.kind with cases ok, failure, defect, aborted and a never-typed default compiles
    And asResult(loadUser("1")) has exactly Op<Result<User, NotFound | DbError>, never, { db: Db }>
    And shield keeps all three type arguments unchanged
    And these are compile errors:
      | statement                                      | why                                |
      | outcome.value on a settled outcome before narrowing | value exists only on kind "ok" |
      | await settle(loadUser("1")).kind               | settle returns an op, not a promise |
      | use(res) where res is a Result                 | use takes an op only               |

  @typetest:10 @wave-b @DL-28 @phase3
  Scenario: scope and spawn type checks are not part of wave A
    Given the scope unit of wave B (T-643)
    Then the fixture of this unit contains no call to scope, no spawn, no Task and no scope-based expected error
    And the types Scope, Task and SpawnOptions may stay exported as types but are not asserted here
    # the former checks (spawn infers Task, children must fit the parent's errors and deps) are re-stated in the scope feature

  @typetest:11 @D-04 @D-61 @core-A10
  Scenario: all, allSettled, race and any keep shape, failures and deps
    Given one (no errors, no deps), two (errors NotFound, returns string), three (deps cache, returns boolean)
    Then all([one, two, three]) has exactly Op<[number, string, boolean], NotFound, { cache: Cache }>
    And all({ a: one, b: two, c: three }, { concurrency: 2 }) has exactly Op<{ a: number; b: string; c: boolean }, NotFound, { cache: Cache }>
    And all over an array built with map and concurrency "unbounded" has exactly Op<User[], NotFound | DbError, { db: Db }>
    And all over a Set of ops has exactly Op<number[], never, {}>
    And allSettled([one, two]) has exactly Op<[Result<number, never>, Result<string, NotFound>], never, {}> and the record form maps likewise
    And race([one, two]) has value number | string and failures NotFound, any([one, two, three]) has value number | string | boolean and deps { cache: Cache }
    And these are compile errors:
      | statement                                              | why                         |
      | all([one], { concurrency: "sequential" })             | number or "unbounded" only |
      | use(all([one, three])) in an op without cache         | member deps are all required |
      | use(all([one, two])) in an op that declares no errors | member failures are declared |
    And use(allSettled([one, two])) in an op that declares no errors compiles

  @typetest:12 @D-03 @D-21 @D-11 @DL-25 @phase3
  Scenario: timeout adds TimeoutLimitError unless a fallback is given
    Then timeout(loadUser("1"), 5000) has exactly Op<User, NotFound | DbError | TimeoutLimitError, { db: Db }>
    And timeout(loadUser("1"), 5000, { orElse: () => undefined }) has exactly Op<User | undefined, NotFound | DbError, { db: Db }>
    And recover(bare, { TimeoutLimitError: (e) => ... }) gives e.ms the type number and removes TimeoutLimitError again
    And use(timeout(loadUser("1"), 5000)) in an op declaring only NotFound | DbError is a compile error
    And timeout(loadUser("1"), "5 seconds") is a compile error
    And the fallback is only accepted inside the trailing options object: timeout(loadUser("1"), 5000, () => undefined) is a compile error

  @typetest:13 @D-39 @D-16 @DL-29 @CC-17 @phase3
  Scenario: resource and airlock types and misuse
    Given connect = airlock({ classify: (cause) => new ConnectFailed({ cause }) })((signal) => dial(url, { signal }))
    Then connect has exactly the type Op<Conn, ConnectFailed, {}>
    And resource(connect, (c) => c.close(), { releaseDeadline: DEFAULT_RELEASE_DEADLINE_MS }) has exactly Op<Resource<Conn>, ConnectFailed, {}>
    And "await using db2 = await use(conn)" compiles inside an op declaring ConnectFailed and db2.value is a Conn
    And Resource<Conn> is assignable to AsyncDisposable
    And these are compile errors:
      | statement                                                       | why                                   |
      | airlock((signal) => dial(url, { signal })) with no classify object | the classifier is required (QG-03)    |
      | resource(connect, (c, outcome) => c.close()) with a second parameter | release receives the value only |
      | "using db2 = await use(conn)" with plain using on an async disposable | an async disposable needs await using |

  @typetest:15 @CC-17 @Q-RP-01 @DL-16 @phase3
  Scenario: an explicit exported union is checked against classify by assignment
    Given type PgError = ConnectionLost | QueryFailed
    Then const pg: Airlock<PgError> = airlock({ classify: (thrown) => new QueryFailed({ cause: thrown }) }) compiles
    And a classify that returns ConnectionLost | QueryFailed compiles under the same annotation
    And a classify whose return type includes a class outside PgError (new Unrelated()) makes the assignment a compile error
    And pg(call) has exactly the type Op<A, PgError, {}> for a call that returns A or a promise of A
    And airlock({ classify }) without an annotation infers the union of what classify returns (no hidden alias is needed)

  @typetest:14 @D-61
  Scenario: combinators nested inside use keep inference
    Given an op declaring NotFound | DbError with deps db
    Then use(recover(timeout(loadUser("1"), 2000), { TimeoutLimitError: () => undefined })) has value type exactly User | undefined
    And use(timeout(loadUser("1"), 2000, { orElse: () => 1 })) has exactly User | number
    And use(map(all([loadUser("1"), loadUser("2")]), ([x, y]) => x.id + y.id)) has exactly string
    And use(recover(race([loadUser("1"), timeout(loadUser("2"), 1)]), { TimeoutLimitError: (e) => e.ms })) has exactly User | number
    And use(orElse(asResult(loadUser("1")), () => 1)) has exactly Result<User, NotFound | DbError> | number
    And use(shield(tap(provide(loadUser("1"), {}), () => {}))) has exactly User
    And use(orElse(loadUser("1"), async () => "later")) has exactly User | string
    And use(orElse(loadUser("1"), (cause) => { throw ... })) has exactly User and adds no deps and no failures
    And use(orElse(loadUser("1"), (e) => e.name === "NotFound" ? cachedOpNeedingCache : 0)) in a parent without cache is a compile error
    And in an op that declares only db, use(settle(timeout(loadUser("1"), 1))) has exactly Result<User, NotFound | DbError | TimeoutLimitError>

  @typetest:3 @DL-02 @QS-38 @phase3
  Scenario: use of a sub-op with an undeclared error or dep is a one-line type error that names it
    Given the fixture compiled once with an op declaring only NotFound that does use(loadUser("1")), and once with an op declaring no db that does use(loadUser("1"))
    When the diagnostics of the type checker are collected as text
    Then the first diagnostic is on the line of the use call, is a single line (no elaboration chain of "Types of property ... are incompatible") and contains the name "DbError"
    And the second diagnostic is a single line and contains the name "db"

  @typetest:7 @DL-12 @phase3
  Scenario: recover removes exactly the handled tags and refuses unknown ones
    Then recover(adminPage("42"), { Forbidden: () => 0 }) has failures exactly NotFound | DbError
    And recover(adminPage("42"), { NotFound: () => 0, DbError: () => 0, Forbidden: () => 0 }) has failures exactly never
    And recover(adminPage("42"), { Missing: () => 0 }) is a compile error naming "Missing"

  @typetest:12 @DL-25 @phase3
  Scenario: timeout adds TimeoutLimitError to the failures and the fallback form removes the need for it
    Then use(timeout(loadUser("1"), 5000)) in an op declaring only NotFound | DbError is a compile error naming "TimeoutLimitError"
    And use(timeout(loadUser("1"), 5000, { orElse: () => undefined })) in the same op compiles and its value type is exactly User | undefined

  @typetest:0 @D-36
  Scenario: a weakened signature is caught
    Given a deliberately loosened copy of the fixture in which one expected-error line is made valid (for example the deps check removed from run)
    When the type checker runs on that copy
    Then it exits non-zero and reports an unused expected-error directive on that line
    # exceptional path: proves the fixture guards the guarantee instead of passing vacuously

  @typetest:0 @D-36 @core-A10
  Scenario: types infer without any in the library constraints
    Then AnyOp is exactly Op<unknown, unknown, never>
    And ValueOf, ErrorOf and Deps of AnyOp are unknown, unknown and never
    And every op type in the fixtures is assignable to AnyOp

  @typetest:0 @D-36
  Scenario: two structurally identical op types from different declarations interoperate
    Given an op typed by hand as (deps: {}, ctx?: RunContext) => Promise<Result<number, never>>
    Then it is assignable to Op<number, never, {}> and usable inside all, race, timeout and use without a cast
    # no brand, so a second copy of the package is compatible

  @typetest:0
  Scenario: a scratch compile writes outside the folders that repository scans walk
    Given a source text with one type error
    When it is compiled in a scratch folder
    Then the compiler reports that one error in a file of a ".work-" folder directly in the package node_modules
    And the folder is removed afterwards
```

Unit tests are generated from this BDD description.
*/

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@rstest/core';

const TEST_DIR = fileURLToPath(new URL('.', import.meta.url));
// Repository-wide scans skip this folder, so none of them can list a scratch file that is gone a moment later.
const SCRATCH_ROOT = join(TEST_DIR, '..', 'node_modules');
const TSC_PATH = join(TEST_DIR, '..', '..', '..', 'node_modules', 'typescript', 'lib', 'tsc.js');
const FIXTURE_NAME = 'typetest.ts';
const FIXTURE_PATH = join(TEST_DIR, FIXTURE_NAME);
const CONFIG_PATH = join(TEST_DIR, 'tsconfig.typetest.json');
const COMPILE_TIMEOUT_MS = 120000;
const LOOSENED_LINE = "  await run(adminPage('42'));\n";
const LOOSENED_REPLACEMENT = "  await run(adminPage('42'), { db });\n";

interface Diagnostic {
  readonly file: string;
  readonly line: number;
  readonly code: string;
  readonly message: string;
  /** Indented lines that follow the first line of a diagnostic (an elaboration chain). */
  readonly continuation: readonly string[];
}

interface Compiled {
  readonly status: number | null;
  readonly diagnostics: readonly Diagnostic[];
}

function parseDiagnostics(output: string): Diagnostic[] {
  const found: Diagnostic[] = [];
  const continuation: string[][] = [];
  for (const text of output.split('\n')) {
    const match = /^(.+?)\((\d+),\d+\): error (TS\d+): (.*)$/.exec(text);
    if (match !== null) {
      found.push({
        file: match[1] ?? '',
        line: Number(match[2]),
        code: match[3] ?? '',
        message: match[4] ?? '',
        continuation: [],
      });
      continuation.push([]);
    } else if (/^\s+\S/.test(text)) {
      continuation[continuation.length - 1]?.push(text);
    }
  }
  return found.map((diagnostic, index) => ({
    ...diagnostic,
    continuation: continuation[index] ?? [],
  }));
}

function compileConfig(configPath: string): Compiled {
  const child = spawnSync(process.execPath, [TSC_PATH, '-p', configPath, '--pretty', 'false'], {
    encoding: 'utf8',
    timeout: COMPILE_TIMEOUT_MS,
  });
  return { status: child.status, diagnostics: parseDiagnostics(child.stdout) };
}

let mainCompile: Compiled | undefined;
function compileFixture(): Compiled {
  mainCompile ??= compileConfig(CONFIG_PATH);
  return mainCompile;
}

/** Compiles one source text as a file of a scratch folder under `SCRATCH_ROOT`, and removes the folder. */
function compileSource(
  name: string,
  source: string,
  extraFiles: Readonly<Record<string, string>> = {},
): Compiled {
  // The package has no dependency, so an install does not create its node_modules.
  mkdirSync(SCRATCH_ROOT, { recursive: true });
  const dir = mkdtempSync(join(SCRATCH_ROOT, '.work-'));
  try {
    for (const [file, text] of Object.entries({ ...extraFiles, [name]: source })) {
      writeFileSync(join(dir, file), text);
    }
    const tsconfig = JSON.parse(readFileSync(CONFIG_PATH, 'utf8')) as {
      compilerOptions: Record<string, unknown>;
    };
    writeFileSync(
      join(dir, 'tsconfig.json'),
      JSON.stringify({
        extends: '../../../../tsconfig.base.json',
        compilerOptions: tsconfig.compilerOptions,
        include: [name],
      }),
    );
    return compileConfig(join(dir, 'tsconfig.json'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const fixtureText = readFileSync(FIXTURE_PATH, 'utf8');
const fixtureLines = fixtureText.split('\n');

interface Region {
  readonly start: number;
  readonly end: number;
}

function regionOf(key: string): Region | undefined {
  const marker = `// @scenario ${key}`;
  const start = fixtureLines.findIndex((line) => line.trim() === marker) + 1;
  if (start === 0) return undefined;
  const next = fixtureLines.findIndex(
    (line, index) => index >= start && line.startsWith('// @scenario '),
  );
  return { start, end: next === -1 ? fixtureLines.length : next };
}

/** Diagnostics inside one scenario region of the fixture, and how many expected-error directives it holds. */
function inspectRegion(key: string): {
  diagnostics: Diagnostic[];
  expectedErrors: number;
} {
  const region = regionOf(key);
  if (region === undefined) return { diagnostics: [], expectedErrors: -1 };
  const diagnostics = compileFixture().diagnostics.filter(
    (d) => d.file.endsWith(FIXTURE_NAME) && d.line >= region.start && d.line <= region.end,
  );
  const expectedErrors = fixtureLines
    .slice(region.start - 1, region.end)
    .filter((line) => /^\s*\/\/ @ts-expect-error/.test(line)).length;
  return { diagnostics, expectedErrors };
}

function expectRegionClean(key: string, expectedErrors: number): void {
  const found = inspectRegion(key);
  expect(found.expectedErrors).toBe(expectedErrors);
  expect(found.diagnostics).toEqual([]);
}

describe('core/typetest', () => {
  it(
    '[new] the fixture file compiles clean under the strict flags',
    () => {
      const compiled = compileFixture();
      expect(compiled.diagnostics).toEqual([]);
      expect(compiled.status).toBe(0);
      expect(fixtureText).not.toMatch(/:\s*any\b|<any[,>]|\bas any\b|\bany\[\]|\|\s*any\b/);
      expect(fixtureText).not.toMatch(/[\w)\]]!(?!=)/);
      expect(fixtureText).not.toMatch(/import\s+\*|export\s+\*/);
      const config = JSON.parse(readFileSync(CONFIG_PATH, 'utf8')) as {
        compilerOptions: Record<string, unknown>;
      };
      expect(config.compilerOptions['target']).toBe('es2024');
      expect(config.compilerOptions['lib']).toEqual(['es2024', 'esnext.disposable', 'dom']);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] NamedError classes have literal tags, typed fields and read-only fields',
    () => {
      expectRegionClean('tagged', 4);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] op shape, inference of value, errors and deps, and the plain function shape',
    () => {
      expectRegionClean('op-shape', 1);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] declared errors are checked for fail and use',
    () => {
      expectRegionClean('fail-use', 4);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] declared deps are checked for use and in the body',
    () => {
      expectRegionClean('deps', 4);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] run returns a promise of the outcome and checks its arguments',
    () => {
      expectRegionClean('run', 4);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] the removed runners are not part of the entry',
    () => {
      expectRegionClean('removed-runners', 4);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] a switch over the four outcome kinds is exhaustive and three cases are not',
    () => {
      expectRegionClean('switch-exhaustive', 2);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] Clock.sleep takes the signal inside an options object',
    () => {
      expectRegionClean('clock-sleep', 1);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] Result is a plain data union that narrows',
    () => {
      expectRegionClean('result', 1);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] recover, orElse, map, mapError and tap compute exact types',
    () => {
      expectRegionClean('recover', 3);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] provide narrows the deps and rejects wrong types',
    () => {
      expectRegionClean('provide', 3);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] settle, asResult and shield types and misuse',
    () => {
      expectRegionClean('settle', 3);
    },
    COMPILE_TIMEOUT_MS,
  );

  it('[new] scope and spawn type checks are not part of wave A', () => {
    expect(fixtureText).not.toMatch(/\bscope\b/);
    expect(fixtureText).not.toMatch(/\bspawn\b/);
    expect(fixtureText).not.toMatch(/\bTask\b/);
    expect(regionOf('tagged')).toBeDefined();
  });

  it(
    '[new] all, allSettled, race and any keep shape, failures and deps',
    () => {
      expectRegionClean('collections', 3);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] timeout adds TimeoutLimitError unless a fallback is given',
    () => {
      expectRegionClean('timeout', 3);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] resource and airlock types and misuse',
    () => {
      expectRegionClean('resource-airlock', 3);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] an explicit exported union is checked against classify by assignment',
    () => {
      expectRegionClean('airlock-union', 1);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] combinators nested inside use keep inference',
    () => {
      expectRegionClean('nesting', 1);
    },
    COMPILE_TIMEOUT_MS,
  );

  describe('use of a sub-op with an undeclared error or dep', () => {
    const header = [
      "import { NamedError, op } from '../../src/index.ts';",
      "import type { Op } from '../../src/index.ts';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class DbError extends NamedError('DbError')<{ cause: unknown }> {}",
      'type Db = { query(): Promise<string> };',
      'declare const loadUser: (id: string) => Op<string, NotFound | DbError, { db: Db }>;',
    ].join('\n');

    function diagnosticFor(
      name: string,
      body: string,
    ): { diagnostic: Diagnostic | undefined; line: number } {
      const source = `${header}\n${body}\n`;
      const line = source.split('\n').findIndex((text) => text.includes('use(loadUser')) + 1;
      const compiled = compileSource(name, source);
      return {
        diagnostic: compiled.diagnostics.find((d) => d.file.endsWith(name)),
        line,
      };
    }

    it(
      '[new] an undeclared error is a one-line type error that names it',
      () => {
        const { diagnostic, line } = diagnosticFor(
          'undeclared-error.ts',
          "export const parent = op<{ errors: NotFound; deps: { db: Db } }>('parent')(async ({ use }) => use(loadUser('1')));",
        );
        expect(diagnostic).toBeDefined();
        expect(diagnostic?.line).toBe(line);
        expect(diagnostic?.continuation).toEqual([]);
        expect(diagnostic?.message).toContain('DbError');
      },
      COMPILE_TIMEOUT_MS,
    );

    it(
      '[new] an undeclared dep is a one-line type error that names it',
      () => {
        const { diagnostic, line } = diagnosticFor(
          'undeclared-dep.ts',
          "export const parent = op<{ errors: NotFound | DbError }>('parent')(async ({ use }) => use(loadUser('1')));",
        );
        expect(diagnostic).toBeDefined();
        expect(diagnostic?.line).toBe(line);
        expect(diagnostic?.continuation).toEqual([]);
        expect(diagnostic?.message).toContain('db');
      },
      COMPILE_TIMEOUT_MS,
    );
  });

  it(
    '[new] recover removes exactly the handled tags and refuses unknown ones',
    () => {
      expectRegionClean('recover-exact', 1);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] timeout adds TimeoutLimitError to the failures and the fallback form removes the need for it',
    () => {
      expectRegionClean('timeout-failures', 1);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] a weakened signature is caught',
    () => {
      // the untouched fixture is clean on that line ...
      expect(fixtureText).toContain(LOOSENED_LINE);
      const line = fixtureLines.indexOf(LOOSENED_LINE.trimEnd()) + 1;
      expect(
        compileFixture().diagnostics.filter((d) => d.line === line || d.line === line - 1),
      ).toEqual([]);
      // ... and the copy in which the deps check is gone reports the unused directive on the line above
      const loosened = fixtureText
        .replace(LOOSENED_LINE, LOOSENED_REPLACEMENT)
        .replace("'../src/index.ts'", "'../../src/index.ts'")
        .replace("'../src/index.ts'", "'../../src/index.ts'");
      const compiled = compileSource(FIXTURE_NAME, loosened);
      expect(compiled.status).not.toBe(0);
      const onDirective = compiled.diagnostics.filter((d) => d.line === line - 1);
      expect(onDirective.map((d) => d.code)).toContain('TS2578');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] types infer without any in the library constraints',
    () => {
      expectRegionClean('any-op', 0);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] two structurally identical op types from different declarations interoperate',
    () => {
      expectRegionClean('interop', 0);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] a scratch compile writes its folder under the package node_modules and removes it',
    () => {
      const compiled = compileSource('scratch-root.ts', "export const count: number = 'one';\n");
      expect(compiled.diagnostics.map((d) => d.code)).toEqual(['TS2322']);
      const file = resolve(compiled.diagnostics[0]?.file ?? '');
      expect(basename(file)).toBe('scratch-root.ts');
      expect(basename(dirname(file))).toMatch(/^\.work-/);
      expect(dirname(dirname(file))).toBe(join(TEST_DIR, '..', 'node_modules'));
      expect(existsSync(dirname(file))).toBe(false);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] a scratch probe that imports a notImplemented() stub compiles clean',
    () => {
      const compiled = compileSource(
        'probe.ts',
        "import { greet } from './stubbed.ts'; export const greeting: string = greet('x');\n",
        {
          'stubbed.ts':
            'export function greet(name: string): string { throw notImplemented(name); }\n',
        },
      );
      expect(compiled.diagnostics).toEqual([]);
      expect(compiled.status).toBe(0);
    },
    COMPILE_TIMEOUT_MS,
  );
});
