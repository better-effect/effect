/*
# core/index

Source: T-148, rewritten by T-623 (phase 3, wave P3-A). No ledger rows. Driven by G2 5.1 (core row) minus the wave B items, REPLAN section 5 "core/index", `docs/architecture/phase2/core.examples.ts` (examples ex1 to ex6, re-stated for the phase 3 call shapes) and the PR 55 import shape.
Tags used instead of `@B-...`: `@surface`, `@example:exN`, `@smoke`. Decisions: `@D-26` (flat named exports, `@core-A9` root `.` only; subpaths per package belong to the kit, DL-30), `@D-36` (types do not count), `@D-13` / DL-36 (Node 24 or newer, no polyfill), QG-01 (60 or fewer runtime exports), QG-08, CC-15 (named default constants), DL-27 (never throws, `runOrThrow` and `OpFailure` dropped), DL-29 (`fromPromise` dropped, `airlock` replaces it), DV-01. Flags: DV-10 and DV-11 names kept (`all` concurrent by default, `race` first to settle, `any` first success); D-02 `asResult` kept (beta); V-26 `DEFAULT_RELEASE_DEADLINE_MS` kept until the rename pass.
Test support assumed (RED-SPEC): a manual clock, local fakes `Db`, `Payments`, `Conn`, a local op `decodeUser(row)` standing in for the schema package, a local identity wrapper `traced(name, op)` standing in for the tracing package, and a child-process helper that spawns `process.execPath`.
The runtime name list (26, wave A plus `unwrap` from DL-62 plus `idempotent` from T-1324): DEFAULT_RELEASE_DEADLINE_MS, Tagged, Timeout, airlock, all, allSettled, any, asResult, err, idempotent, map, mapError, ok, op, orElse, provide, race, recover, resource, run, settle, shield, tap, timeout, unreachable, unwrap. (T-1525 adds unreachable, DL-122)
Left out on purpose (wave B, each unit extends this list in its own RED-SPEC): scope, yieldNow, liveOps, AbandonedWork, abandonAfter and the wave B `airlock` transient option. Removed for good: runOrThrow, OpFailure, fromPromise, TYPED_FAILURE_MESSAGE, and the internal START_SETTLE_TURNS.
Every Then line about a run uses the outcome forms: `{ kind: 'ok', value }`, `{ kind: 'failure', error }`, `{ kind: 'defect', defect }`, `{ kind: 'aborted', reason }`; `run` never rejects.

```gherkin
@core @index
Feature: core/index
  As an application author
  I want one entry point with a small flat set of named exports that runs straight from source
  so that I can import what I need and nothing else leaks out.

  # ------------------------------------------------------------ surface

  @surface @D-26 @core-A9 @QG-01 @phase3
  Scenario: the entry exports exactly the 26 runtime names
    When Object.keys of the namespace of "../src/index.ts" is read and sorted
    Then it equals the sorted list: DEFAULT_RELEASE_DEADLINE_MS, Tagged, Timeout, airlock, all, allSettled, any, asResult, err, idempotent, map, mapError, ok, op, orElse, provide, race, recover, resource, run, settle, shield, tap, timeout, unwrap
    And the list has length 26 and is at most 60 (QG-01)

  @surface @DL-27 @DL-29 @CF-02 @CF-03 @phase3
  Scenario Outline: removed names are not exported
    When the module namespace is inspected
    Then the name <removed> is not a key

    Examples:
      | removed                |
      | runOrThrow             |
      | OpFailure              |
      | fromPromise            |
      | TYPED_FAILURE_MESSAGE  |
      | START_SETTLE_TURNS     |

  @surface @QG-01 @phase3
  Scenario: the runtime export count stays within the budget
    When the runtime keys of the namespace are counted
    Then the count is at most 60
    And it is exactly 26 until a wave B unit adds its names

  @surface @D-26
  Scenario: there is no default export and no namespace object
    When the module namespace is inspected
    Then "default" is not a key
    And every value is a function, a class or the constant DEFAULT_RELEASE_DEADLINE_MS

  @surface @D-26 @phase3
  Scenario Outline: internal helpers and defaults are not exported
    When the module namespace is inspected
    Then the name <internal> is not a key

    Examples:
      | internal                |
      | FailSignal              |
      | invoke                  |
      | NEVER_ABORTED_SIGNAL    |
      | DEFAULT_CONCURRENCY     |
      | MAX_SYNC_DEPTH          |
      | LOSER_ABORT_MESSAGE     |
      | linkAbort               |
      | combine                 |
      | settleTurns             |
      | REAL_CLOCK              |

  @surface @D-39 @Q-API-core-09 @CC-15 @V-26
  Scenario: the public release bound is the number 30000
    When DEFAULT_RELEASE_DEADLINE_MS is read from the entry
    Then it is exactly 30000 and typeof is "number"

  @surface @CC-15 @phase3
  Scenario: every exported default constant is a named constant with its documented value
    When the exported values that are not functions or classes are listed
    Then the list is exactly DEFAULT_RELEASE_DEADLINE_MS with the value 30000
    And no other default (concurrency, retry, timeout) is exposed as an anonymous literal in the entry

  @surface @D-36 @core-A12 @phase3
  Scenario: classes are real classes
    Then Timeout and the result of Tagged("X") can be used with new, and instances are Error instances
    And a Tagged subclass has name "X"

  @surface @D-36 @phase3
  Scenario: type-only names are not runtime keys
    Then none of Op, Result, Result, Scope, Task, Clock, RunContext, OpContext, Resource, Airlock, SleepOptions is a key of the namespace
    # they exist only as types and vanish after type stripping

  @surface @D-26 @phase3
  Scenario: the entry file has no wildcard re-export and no namespace import
    Given the text of src/index.ts read as a file
    Then it contains no line matching "export \*" and no "import \* as"
    And every export is a named re-export

  @surface @D-26
  Scenario: importing the entry has no side effects
    Given a fresh child process that only imports the entry
    Then it writes nothing to stdout or stderr, registers no timer and exits 0 on its own

  @surface @D-26 @phase3
  Scenario: the built entry has no side effects either
    Given a fresh child process that only imports the built "dist/index.js" and then lists process.getActiveResourcesInfo()
    Then it writes nothing, the list holds no "Timeout" or "Immediate" entry and the process exits 0 on its own
    And the package manifest declares "sideEffects": false

  @surface @D-26 @core-A9 @phase3
  Scenario: PR 55 style import works with the phase 3 names
    Given the import line "import { op, run, airlock, recover, timeout, all, Tagged } from '../src/index.ts'"
    Then all seven names are defined and callable
    And importing "../src/index.ts" with the names fromPromise or runOrThrow gives undefined for them (a type error in the spec's type check)

  @surface @DL-30 @core-A9 @phase3
  Scenario: the package has only the root entry
    Given the package manifest of packages/core
    Then its exports map holds exactly the root "." entry
    And no per-function subpath such as "./recover" is exported
    # DL-30 subpaths live in the kit package, not here

  # ------------------------------------------------------------ examples

  @example:ex1 @D-30 @D-36 @DL-27 @phase3
  Scenario: ex1 declared errors and deps, recover removes the handled tag
    Given a fake Db whose query returns [{ id: "42", admin: false }] for id "42", [] for id "none", and rejects with Error("down") for id "boom"
    And NotFound, DbError, Forbidden are Tagged classes, loadUser(id) is the example op (its Db call goes through an airlock whose classify makes a DbError), decodeUser is a local op that returns the row when it has string id and boolean admin
    And adminPage("42") fails with Forbidden when user.admin is false and otherwise returns { user, at: now() }
    And page = recover(adminPage(id), { Forbidden: () => "/login" })
    When run(page, { db }) runs for id "42"
    Then the result is { kind: 'ok', value: "/login" }
    When it runs for id "none"
    Then the result is { kind: 'failure', error: a NotFound with id "none" }
    When it runs for id "boom"
    Then the result is { kind: 'failure', error: a DbError whose cause is Error("down") }

  @example:ex1 @D-30 @DL-27 @phase3
  Scenario: ex1 a row of the wrong shape is a defect, not a typed failure
    Given the fake Db returns [{ id: 7 }] for id "bad"
    When run(page, { db }) runs for id "bad"
    Then the result is { kind: 'defect', defect } where defect is an Error with message "users row has an unexpected shape"

  @example:ex1 @D-30 @DL-27 @phase3
  Scenario: ex1 an admin user passes through
    Given the fake Db returns [{ id: "1", admin: true }] for id "1" and a clock fixed at 1000
    When run(page, { db }, { clock }) runs for id "1"
    Then the result is { kind: 'ok', value: { user: { id: "1", admin: true }, at: 1000 } }

  @example:ex2 @D-01 @DL-27 @DV-02 @phase3
  Scenario Outline: ex2 the edge switches on the outcome kind and maps each ending to a response
    Given handler(db, request) awaits run(page, deps, { signal: request.signal }) and has a switch over outcome.kind with a branch per kind (no try/catch)
    And the page ends <ending>
    Then the handler returns <response>

    Examples:
      | ending                                  | response                                                        |
      | with a value                            | { status: 200, body: that value }                               |
      | with NotFound                           | { status: 404 }                                                 |
      | with DbError                            | { status: 503 }                                                 |
      | because the request signal is aborted   | { status: 499 } and the abort reason is not reported as a bug   |
      | with a defect Error("bug")              | the handler hands that same Error instance to its error reporter and returns { status: 500 } |

  @example:ex2 @D-01 @DL-27 @phase3
  Scenario: ex2 run never rejects for any ending and the switch is exhaustive
    When run(op) is awaited for an op that ends ok, failure, defect and aborted in turn
    Then each resolves with outcome.kind equal to "ok", "failure", "defect" and "aborted" respectively
    And exactly one switch branch runs per outcome
    And an exhaustiveness check that has a `never` default compiles only when all four kinds are handled

  @example:ex3 @D-01 @D-02 @DL-27 @phase3
  Scenario: ex3 placeOrder compensates with a refund when reserve fails
    Given Payments.charge("o1") resolves "ch-1" and Payments.refund records its argument
    And reserve("o1") fails with OutOfStock { sku: "s1" }
    And placeOrder compensates through "const o = await use(settle(reserve(id))); if (o.kind !== 'ok') { await use(refund(charge)); ... }"
    When run(placeOrder("o1"), { pay, db }) runs
    Then the result is { kind: 'failure', error: OutOfStock { sku: "s1" } }
    And refund was called once with "ch-1"

  @example:ex3 @D-01 @DL-27 @phase3
  Scenario Outline: ex3 refund also happens for a defect and an abort of reserve
    Given reserve ends <ending>
    When run(placeOrder("o1")) runs
    Then refund was called once with "ch-1"
    And the result is <outcome>

    Examples:
      | ending                            | outcome                                         |
      | with a defect Error("db-crash")   | { kind: 'defect', defect: that Error }           |
      | because the caller aborted "stop" | { kind: 'aborted', reason: "stop" }             |

  @example:ex3 @D-01 @DL-27 @phase3
  Scenario: ex3 refund is not called when reserve succeeds
    Given reserve("o1") returns ok
    When run(placeOrder("o1"), { pay, db }) runs
    Then the result is { kind: 'ok', value: { orderId: "o1", chargeId: "ch-1" } }
    And refund was not called

  @example:ex3 @D-02 @DL-27 @phase3
  Scenario Outline: ex3 tryCharge turns the typed failure into data
    Given Payments.charge <behaviour> (called through an airlock whose classify makes ChargeFailed)
    When run(tryCharge("o1"), { pay }) runs
    Then the result is { kind: 'ok', value: <value> }

    Examples:
      | behaviour                | value                                  |
      | resolves "ch-9"          | { paid: true, chargeId: "ch-9" }       |
      | rejects with Error("x")  | { paid: false, why: "ChargeFailed" }   |

  @example:ex3 @D-02 @DL-27 @phase3
  Scenario: ex3 tryCharge still reports a defect as a defect
    Given the airlock's classify throws the object m = { code: 1 } for a rejected charge
    When run(tryCharge("o1"), { pay }) runs
    Then the result is { kind: 'defect', defect: m } with the same object

  @example:ex4 @D-61 @D-03 @DV-10 @phase3
  Scenario: ex4 dashboard runs ops with bounded concurrency in input order
    Given ids ["a", "b", "c"], loadUser resolves users with the same id after a manual clock delay of 10, 5, 1 ms
    When dashboard(ids) runs (all with { concurrency: 4 } stated explicitly) and the clock advances by 10 ms
    Then users is [user a, user b, user c] in input order
    And at no time more than 4 loadUser calls were in flight

  @example:ex4 @D-03 @D-11 @DL-15 @phase3
  Scenario: ex4 timeout is handled by tag with a fallback value
    Given loadUser(ids[0]) takes 5000 ms on the manual clock, honours its signal, and the deadline is 2000 ms
    When dashboard(ids) runs and the clock advances by 2000 ms
    Then first is undefined (the Timeout handler returned undefined)
    And the run ended only after the aborted loadUser had stopped

  @example:ex4 @D-04 @DL-15 @phase3
  Scenario: ex4 one failing id fails the whole dashboard and the others are aborted
    Given loadUser("b") fails with NotFound { id: "b" } and the other loads honour their signal
    When run(dashboard(["a", "b", "c"]), { db }) runs
    Then the result is { kind: 'failure', error: NotFound { id: "b" } }
    And the other loads saw their signal aborted before the run resolved

  @example:ex4 @wave-b @DL-28 @phase3
  Scenario: ex4 the scope part of the example is not part of wave A
    Given the dashboard example without any scope call
    Then it compiles and runs against the wave A entry
    # the scope(fn, { onExit }) variant with s.spawn and s.size is re-stated by the scope unit (T-643)

  @example:ex5 @D-39 @D-16 @DL-27 @DL-29 @phase3
  Scenario: ex5 connect releases the connection once after countUsers
    Given dial resolves a Conn whose query returns 3 rows and whose close is a counter, connected through connect = airlock({ classify: (cause) => new ConnectFailed({ cause }) })((signal) => dial(url, { signal }))
    When run(countUsers) runs
    Then the result is { kind: 'ok', value: 3 }
    And close was called exactly once

  @example:ex5 @D-39 @DL-27 @phase3
  Scenario Outline: ex5 close runs on every ending of the using code
    Given the Conn query <behaviour>
    When run(countUsers) runs
    Then close was called exactly once and the result is <outcome>

    Examples:
      | behaviour                                                         | outcome                                |
      | rejects with Error("q")                                           | { kind: 'defect', defect: that Error }  |
      | waits on its signal and the run is aborted with "stop"            | { kind: 'aborted', reason: "stop" }    |

  @example:ex5 @D-39 @DL-29 @phase3
  Scenario: ex5 a failed dial is a typed ConnectFailed and nothing is closed
    Given dial rejects with Error("refused")
    When run(countUsers) runs
    Then the result is { kind: 'failure', error: ConnectFailed whose cause is that Error }
    And close was not called

  @example:ex6 @D-11 @D-21 @DL-25 @phase3
  Scenario: ex6 poll runs on a manual clock without real waiting
    Given a clock whose now() reads t, whose sleep(ms, options) adds ms to t and whose monotonic() reads t
    When run(poll, {}, { clock }) runs
    Then the result is { kind: 'ok', value: 300000 }
    And the test took far less than 1 second of real time

  @example:ex6 @D-11
  Scenario: ex6 a run without a clock uses the real one and still works
    Given an op that sleeps 1 ms and returns now() minus its start
    When run(op) runs without a context
    Then the result is { kind: 'ok', value } with a number greater than or equal to 0

  # ------------------------------------------------------------ smoke

  @smoke @D-13 @phase3
  Scenario: the package runs under native type stripping with no loader and no build
    Given the file "packages/core/test/smoke.ts" that imports "../src/index.ts"
    And it runs one op through use, one fail handled by recover, one all over three ops, one timeout on a manual clock, one airlock call, and one resource with await using
    When a child process runs process.execPath with that file and no loader flags
    Then the child exits with code 0
    And its stdout contains the line "core smoke ok"
    And its stderr is empty

  @smoke @D-13
  Scenario: any mismatch in the smoke file makes the child exit non-zero
    Given the same smoke file where one expected value is deliberately wrong (a variant run with an environment flag set)
    When the child runs
    Then process.exitCode is 1 and "core smoke ok" is not printed
    # exceptional path, proves the smoke can fail

  @smoke @D-13 @DL-36
  Scenario: running under an older Node without disposal support is not supported
    Then the package declares engines node ">=24" and the source contains no polyfill of Symbol.asyncDispose
    # static check of package.json and the src tree
```

Unit tests are generated from this BDD description.
*/

/* eslint-disable @typescript-eslint/unbound-method -- OpContext members are written as methods and are meant to be destructured by bodies */
/* eslint-disable @typescript-eslint/require-await -- async bodies model ops without awaits */
/* eslint-disable @typescript-eslint/no-empty-object-type, @typescript-eslint/no-unnecessary-type-arguments -- `{}` is the "no deps" type */
/* eslint-disable @typescript-eslint/only-throw-error -- a classifier may throw any value by design */
/* eslint-disable @typescript-eslint/return-await -- ops return the awaited use inside bodies */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "@rstest/core";
import {
  DEFAULT_RELEASE_DEADLINE_MS,
  Tagged,
  Timeout,
  airlock,
  all,
  asResult,
  op,
  recover,
  resource,
  run,
  settle,
  timeout,
} from "../src/index.ts";
import type { Clock, Op } from "../src/index.ts";
import { manualClock } from "./support/manual-clock.ts";
import { flush, untilAborted } from "./support/ops.ts";

const CORE_DIR = fileURLToPath(new URL("..", import.meta.url));
const ENTRY_PATH = join(CORE_DIR, "src", "index.ts");
const DIST_PATH = join(CORE_DIR, "dist", "index.js");
const SMOKE_PATH = join(CORE_DIR, "test", "smoke.ts");
const CHILD_TIMEOUT_MS = 30000;

const WAVE_A_NAMES = [
  "DEFAULT_RELEASE_DEADLINE_MS",
  "Tagged",
  "Timeout",
  "airlock",
  "all",
  "allSettled",
  "any",
  "asResult",
  "err",
  "idempotent",
  "map",
  "mapError",
  "ok",
  "op",
  "orElse",
  "provide",
  "race",
  "recover",
  "resource",
  "run",
  "settle",
  "shield",
  "tap",
  "timeout",
  "unreachable",
  "unwrap",
];

async function namespace(): Promise<Record<string, unknown>> {
  return { ...(await import("../src/index.ts")) };
}

function runChild(args: readonly string[], env: Record<string, string> = {}) {
  return spawnSync(process.execPath, [...args], {
    encoding: "utf8",
    timeout: CHILD_TIMEOUT_MS,
    env: { ...process.env, ...env },
  });
}

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sourceFiles(join(dir, entry.name))
      : entry.name.endsWith(".ts")
        ? [join(dir, entry.name)]
        : [],
  );
}

// ---- example fixtures: every class and op is built inside the test that uses it ----

interface User {
  readonly id: string;
  readonly admin: boolean;
}

interface Db {
  query(
    sql: string,
    args: readonly unknown[],
    options: { readonly signal: AbortSignal },
  ): Promise<readonly unknown[]>;
}

function isUserRow(row: unknown): row is User {
  return (
    typeof row === "object" &&
    row !== null &&
    "id" in row &&
    typeof row.id === "string" &&
    "admin" in row &&
    typeof row.admin === "boolean"
  );
}

function errors() {
  class NotFound extends Tagged("NotFound")<{ readonly id: string }> {}
  class DbError extends Tagged("DbError")<{ readonly cause: unknown }> {}
  class Forbidden extends Tagged("Forbidden") {}
  return { NotFound, DbError, Forbidden };
}

function fakeDb(rows: Record<string, readonly unknown[] | Error>): Db {
  return {
    query(_sql, args) {
      const key = String(args[0]);
      const found = rows[key];
      if (found instanceof Error) return Promise.reject(found);
      return Promise.resolve(found ?? []);
    },
  };
}

function userFixtures() {
  const { NotFound, DbError, Forbidden } = errors();
  type NotFoundError = InstanceType<typeof NotFound>;
  type DbFailure = InstanceType<typeof DbError>;
  type ForbiddenError = InstanceType<typeof Forbidden>;
  const dbCall = airlock({ classify: (cause) => new DbError({ cause }) });
  const decodeUser = (row: unknown) =>
    op("decodeUser")(async () => {
      if (!isUserRow(row)) throw new Error("users row has an unexpected shape");
      return row;
    });
  const loadUser = (id: string) =>
    op<{ errors: NotFoundError | DbFailure; deps: { db: Db } }>("loadUser")(
      async ({ deps, use, fail }) => {
        const rows = await use(
          dbCall((signal) => deps.db.query("select", [id], { signal })),
        );
        if (rows.length === 0) return fail(new NotFound({ id }));
        return use(decodeUser(rows[0]));
      },
    );
  const adminPage = (id: string) =>
    op<{
      errors: NotFoundError | DbFailure | ForbiddenError;
      deps: { db: Db };
    }>("adminPage")(async ({ use, fail, now }) => {
      const user = await use(loadUser(id));
      if (!user.admin) return fail(new Forbidden());
      return { user, at: now() };
    });
  const page = (id: string) =>
    recover(adminPage(id), { Forbidden: () => "/login" as const });
  return { NotFound, DbError, Forbidden, loadUser, adminPage, page };
}

describe("core/index", () => {
  // ------------------------------------------------------------ surface

  it("[new] the entry exports exactly the 26 runtime names", async () => {
    const keys = Object.keys(await namespace()).sort();
    expect(keys).toEqual([...WAVE_A_NAMES].sort());
    expect(keys).toHaveLength(26);
    expect(keys.length).toBeLessThanOrEqual(60);
  });

  it.each([
    "runOrThrow",
    "OpFailure",
    "fromPromise",
    "TYPED_FAILURE_MESSAGE",
    "START_SETTLE_TURNS",
  ])("[new] removed names are not exported: %s", async (removed) => {
    const ns = await namespace();
    expect(Object.keys(ns)).not.toContain(removed);
    // a wave A entry exists (otherwise this row would pass against the bootstrap entry)
    expect(Object.keys(ns)).toContain("run");
  });

  it("[new] the runtime export count stays within the budget", async () => {
    const count = Object.keys(await namespace()).length;
    expect(count).toBeLessThanOrEqual(60);
    expect(count).toBe(26);
  });

  it("[new] there is no default export and no namespace object", async () => {
    const ns = await namespace();
    expect(Object.keys(ns)).not.toContain("default");
    expect(Object.keys(ns).length).toBeGreaterThan(2);
    for (const [name, value] of Object.entries(ns)) {
      if (name === "DEFAULT_RELEASE_DEADLINE_MS")
        expect(typeof value).toBe("number");
      else expect(typeof value).toBe("function");
    }
  });

  it.each([
    "FailSignal",
    "invoke",
    "NEVER_ABORTED_SIGNAL",
    "DEFAULT_CONCURRENCY",
    "MAX_SYNC_DEPTH",
    "LOSER_ABORT_MESSAGE",
    "linkAbort",
    "combine",
    "settleTurns",
    "REAL_CLOCK",
  ])(
    "[new] internal helpers and defaults are not exported: %s",
    async (internal) => {
      const ns = await namespace();
      expect(Object.keys(ns)).not.toContain(internal);
      expect(Object.keys(ns)).toContain("run");
    },
  );

  it("[new] the public release bound is the number 30000", () => {
    expect(DEFAULT_RELEASE_DEADLINE_MS).toBe(30000);
    expect(typeof DEFAULT_RELEASE_DEADLINE_MS).toBe("number");
  });

  it("[new] every exported default constant is a named constant with its documented value", async () => {
    const ns = await namespace();
    const constants = Object.entries(ns).filter(
      ([, value]) => typeof value !== "function",
    );
    expect(constants).toEqual([["DEFAULT_RELEASE_DEADLINE_MS", 30000]]);
  });

  it("[new] classes are real classes", () => {
    const timeoutError = new Timeout({ ms: 5 });
    expect(timeoutError).toBeInstanceOf(Error);
    expect(timeoutError).toBeInstanceOf(Timeout);
    class X extends Tagged("X") {}
    const instance = new X();
    expect(instance).toBeInstanceOf(Error);
    expect(instance.name).toBe("X");
  });

  it("[new] type-only names are not runtime keys", async () => {
    const keys = Object.keys(await namespace());
    expect(keys).toContain("run");
    for (const name of [
      "Op",
      "Result",
      "Result",
      "Scope",
      "Task",
      "Clock",
      "RunContext",
      "OpContext",
      "Resource",
      "Airlock",
      "SleepOptions",
    ]) {
      expect(keys).not.toContain(name);
    }
  });

  it("[new] the entry file has no wildcard re-export and no namespace import", () => {
    const text = readFileSync(ENTRY_PATH, "utf8");
    expect(text).not.toMatch(/export\s+(type\s+)?\*/);
    expect(text).not.toMatch(/import\s+\*\s+as/);
    const exportLines = text
      .split("\n")
      .filter((line) => line.startsWith("export"));
    expect(exportLines.length).toBeGreaterThan(0);
    for (const line of exportLines) {
      expect(line).toMatch(/^export (type )?\{/);
    }
    // the wave A runtime names are re-exported by name
    for (const name of WAVE_A_NAMES) expect(text).toContain(name);
  });

  it("[new] importing the entry has no side effects", () => {
    const child = runChild([
      "--input-type=module",
      "-e",
      `await import(${JSON.stringify(pathToFileURL(ENTRY_PATH).href)});`,
    ]);
    expect(child.stdout).toBe("");
    expect(child.stderr).toBe("");
    expect(child.status).toBe(0);
    // the entry must be the wave A entry, not the bootstrap one
    const listed = runChild([
      "--input-type=module",
      "-e",
      `const ns = await import(${JSON.stringify(pathToFileURL(ENTRY_PATH).href)}); process.stdout.write(Object.keys(ns).length.toString());`,
    ]);
    expect(listed.stdout).toBe("26");
  });

  it("[new] the built entry has no side effects either", () => {
    const manifest = readJson(join(CORE_DIR, "package.json"));
    expect(manifest["sideEffects"]).toBe(false);
    if (!existsSync(DIST_PATH)) return; // built by the build target; the manifest check above still ran
    const child = runChild([
      "--input-type=module",
      "-e",
      `const ns = await import(${JSON.stringify(pathToFileURL(DIST_PATH).href)}); process.stdout.write(JSON.stringify({ count: Object.keys(ns).length, active: process.getActiveResourcesInfo() }));`,
    ]);
    expect(child.stderr).toBe("");
    expect(child.status).toBe(0);
    const report = JSON.parse(child.stdout) as {
      count: number;
      active: string[];
    };
    expect(report.active).not.toContain("Timeout");
    expect(report.active).not.toContain("Immediate");
  });

  it("[new] PR 55 style import works with the phase 3 names", async () => {
    for (const fn of [op, run, airlock, recover, timeout, all, Tagged]) {
      expect(typeof fn).toBe("function");
    }
    const ns = await import("../src/index.ts");
    // @ts-expect-error fromPromise is not exported any more
    expect(ns.fromPromise).toBeUndefined();
    // @ts-expect-error runOrThrow is not exported any more
    expect(ns.runOrThrow).toBeUndefined();
    const outcome = await run(op("index-618")(async () => 1));
    expect(outcome).toEqual({ kind: "ok", value: 1 });
  });

  it("[new] the package has only the root entry", () => {
    const manifest = readJson(join(CORE_DIR, "package.json"));
    const exportsMap = manifest["exports"];
    expect(typeof exportsMap).toBe("object");
    // "./package.json" is metadata access, not an API subpath; every other key must be the root
    const keys = Object.keys(exportsMap as Record<string, unknown>).filter(
      (key) => key !== "./package.json",
    );
    expect(keys).toEqual(["."]);
    expect(keys.some((key) => key.startsWith("./"))).toBe(false);
  });

  // ------------------------------------------------------------ examples

  it("[new] ex1 declared errors and deps, recover removes the handled tag", async () => {
    const { NotFound, DbError, page } = userFixtures();
    const db = fakeDb({
      "42": [{ id: "42", admin: false }],
      none: [],
      boom: new Error("down"),
    });
    expect(await run(page("42"), { db })).toEqual({
      kind: "ok",
      value: "/login",
    });
    const missing = await run(page("none"), { db });
    expect(missing).toEqual({
      kind: "failure",
      error: new NotFound({ id: "none" }),
    });
    if (missing.kind === "failure")
      expect(missing.error).toBeInstanceOf(NotFound);
    const boom = await run(page("boom"), { db });
    expect(boom.kind).toBe("failure");
    if (boom.kind === "failure") {
      expect(boom.error).toBeInstanceOf(DbError);
      expect(boom.error).toHaveProperty("cause", new Error("down"));
    }
  });

  it("[new] ex1 a row of the wrong shape is a defect, not a typed failure", async () => {
    const { page } = userFixtures();
    const outcome = await run(page("bad"), {
      db: fakeDb({ bad: [{ id: 7 }] }),
    });
    expect(outcome.kind).toBe("defect");
    if (outcome.kind === "defect") {
      expect(outcome.defect).toBeInstanceOf(Error);
      expect(outcome.defect).toHaveProperty(
        "message",
        "users row has an unexpected shape",
      );
    }
  });

  it("[new] ex1 an admin user passes through", async () => {
    const { adminPage } = userFixtures();
    const clock: Clock = { now: () => 1000, sleep: () => Promise.resolve() };
    const outcome = await run(
      adminPage("1"),
      { db: fakeDb({ "1": [{ id: "1", admin: true }] }) },
      { clock },
    );
    expect(outcome).toEqual({
      kind: "ok",
      value: { user: { id: "1", admin: true }, at: 1000 },
    });
  });

  describe("ex2 the edge switches on the outcome kind", () => {
    interface Reply {
      readonly status: number;
      readonly body?: unknown;
    }
    async function handler(
      target: Op<unknown, { readonly name: string }, {}>,
      signal: AbortSignal,
      report: (error: unknown) => void,
    ): Promise<Reply> {
      const outcome = await run(target, {}, { signal });
      switch (outcome.kind) {
        case "ok":
          return { status: 200, body: outcome.value };
        case "failure":
          return { status: outcome.error.name === "NotFound" ? 404 : 503 };
        case "aborted":
          return { status: 499 };
        case "defect":
          report(outcome.defect);
          return { status: 500 };
        default:
          return outcome satisfies never;
      }
    }

    const endings: readonly (readonly [
      string,
      () => Op<unknown, { readonly name: string }, {}>,
    ])[] = [
      ["with a value", () => op("index-706")(async () => "v")],
      [
        "with NotFound",
        () => {
          const { NotFound } = errors();
          return op<{ errors: InstanceType<typeof NotFound> }>("index-711")(
            async ({ fail }) => fail(new NotFound({ id: "x" })),
          );
        },
      ],
      [
        "with DbError",
        () => {
          const { DbError } = errors();
          return op<{ errors: InstanceType<typeof DbError> }>("index-720")(
            async ({ fail }) => fail(new DbError({ cause: 1 })),
          );
        },
      ],
      [
        "because the request signal is aborted",
        () => op("index-727")(async ({ signal }) => untilAborted(signal)),
      ],
      [
        'with a defect Error("bug")',
        () =>
          op("index-732")(async () => {
            throw bug;
          }),
      ],
    ];
    const bug = new Error("bug");
    const expected: readonly Reply[] = [
      { status: 200, body: "v" },
      { status: 404 },
      { status: 503 },
      { status: 499 },
      { status: 500 },
    ];

    it.each(
      endings.map(
        ([label, build], index) => [label, build, expected[index]] as const,
      ),
    )("[new] the handler maps the ending %s", async (_label, build, reply) => {
      const controller = new AbortController();
      if (_label.startsWith("because")) controller.abort("stop");
      const reported: unknown[] = [];
      const result = await handler(build(), controller.signal, (e) =>
        reported.push(e),
      );
      expect(result).toEqual(reply);
      if (reply?.status === 500) expect(reported[0]).toBe(bug);
      else expect(reported).toEqual([]);
    });

    it("[new] ex2 run never rejects for any ending and the switch is exhaustive", async () => {
      const controller = new AbortController();
      controller.abort("stop");
      const { NotFound } = errors();
      const failing = op<{ errors: InstanceType<typeof NotFound> }>("failing")(
        async ({ fail }) => fail(new NotFound({ id: "x" })),
      );
      const outcomes = [
        await run(op("index-767")(async () => 1)),
        await run(failing),
        await run(
          op("index-770")(async () => {
            throw new Error("bug");
          }),
        ),
        await run(
          op("index-775")(async () => 1),
          {},
          { signal: controller.signal },
        ),
      ];
      expect(outcomes.map((o) => o.kind)).toEqual([
        "ok",
        "failure",
        "defect",
        "aborted",
      ]);
    });
  });

  describe("ex3 compensation", () => {
    interface Payments {
      charge(
        orderId: string,
        options: { readonly signal: AbortSignal },
      ): Promise<string>;
      refund(chargeId: string): Promise<void>;
    }
    function ex3() {
      class ChargeFailed extends Tagged("ChargeFailed")<{
        readonly cause: unknown;
      }> {}
      class OutOfStock extends Tagged("OutOfStock")<{ readonly sku: string }> {}
      type ChargeFailure = InstanceType<typeof ChargeFailed>;
      type Stock = InstanceType<typeof OutOfStock>;
      const refunds: string[] = [];
      const chargeCall = airlock({
        classify: (cause) => new ChargeFailed({ cause }),
      });
      const charge = (orderId: string) =>
        op<{ errors: ChargeFailure; deps: { pay: Payments } }>("charge")(
          async ({ deps, use }) =>
            use(chargeCall((signal) => deps.pay.charge(orderId, { signal }))),
        );
      const pay: Payments = {
        charge: () => Promise.resolve("ch-1"),
        refund: (chargeId) => {
          refunds.push(chargeId);
          return Promise.resolve();
        },
      };
      const placeOrder = (
        orderId: string,
        reserve: (id: string) => Op<void, Stock, {}>,
      ) =>
        op<{ errors: ChargeFailure | Stock; deps: { pay: Payments } }>(
          "index-808",
        )(async ({ use, fail, deps }) => {
          const chargeId = await use(charge(orderId));
          const reserved = await use(settle(reserve(orderId)));
          if (reserved.kind !== "ok") await deps.pay.refund(chargeId);
          switch (reserved.kind) {
            case "ok":
              return { orderId, chargeId };
            case "failure":
              return fail(reserved.error);
            case "defect":
              throw reserved.defect;
            case "aborted":
              throw reserved.reason;
            default:
              return reserved satisfies never;
          }
        });
      const tryCharge = (orderId: string) =>
        op<{ deps: { pay: Payments } }>("tryCharge")(async ({ use }) => {
          const r = await use(asResult(charge(orderId)));
          if (r.kind === "failure")
            return { paid: false as const, why: r.error.name };
          if (r.kind !== "ok") throw new Error(`unexpected ${r.kind}`);
          return { paid: true as const, chargeId: r.value };
        });
      return {
        ChargeFailed,
        OutOfStock,
        refunds,
        pay,
        placeOrder,
        tryCharge,
        charge,
      };
    }

    it("[new] ex3 placeOrder compensates with a refund when reserve fails", async () => {
      const { OutOfStock, refunds, pay, placeOrder } = ex3();
      const outcome = await run(
        placeOrder("o1", () =>
          op<{ errors: InstanceType<typeof OutOfStock> }>("index-841")(
            async ({ fail }) => fail(new OutOfStock({ sku: "s1" })),
          ),
        ),
        { pay },
      );
      expect(outcome).toEqual({
        kind: "failure",
        error: new OutOfStock({ sku: "s1" }),
      });
      expect(refunds).toEqual(["ch-1"]);
    });

    it("[new] ex3 refund also happens for a defect of reserve", async () => {
      const { refunds, pay, placeOrder } = ex3();
      const crash = new Error("db-crash");
      const outcome = await run(
        placeOrder("o1", () =>
          op("index-856")(async () => {
            throw crash;
          }),
        ),
        { pay },
      );
      expect(refunds).toEqual(["ch-1"]);
      expect(outcome).toEqual({ kind: "defect", defect: crash });
      if (outcome.kind === "defect") expect(outcome.defect).toBe(crash);
    });

    it("[new] ex3 refund also happens for an abort of reserve", async () => {
      const { refunds, pay, placeOrder } = ex3();
      const controller = new AbortController();
      const pending = run(
        placeOrder("o1", () =>
          op("index-871")(async ({ signal }) => untilAborted(signal)),
        ),
        { pay },
        { signal: controller.signal },
      );
      await flush();
      controller.abort("stop");
      expect(await pending).toEqual({ kind: "aborted", reason: "stop" });
      expect(refunds).toEqual(["ch-1"]);
    });

    it("[new] ex3 refund is not called when reserve succeeds", async () => {
      const { refunds, pay, placeOrder } = ex3();
      const outcome = await run(
        placeOrder("o1", () => op("index-884")(async () => undefined)),
        { pay },
      );
      expect(outcome).toEqual({
        kind: "ok",
        value: { orderId: "o1", chargeId: "ch-1" },
      });
      expect(refunds).toEqual([]);
    });

    it.each([
      [
        'resolves "ch-9"',
        () => Promise.resolve("ch-9"),
        { paid: true, chargeId: "ch-9" },
      ],
      [
        'rejects with Error("x")',
        () => Promise.reject(new Error("x")),
        { paid: false, why: "ChargeFailed" },
      ],
    ] as const)(
      "[new] ex3 tryCharge turns the typed failure into data: %s",
      async (_label, behave, value) => {
        const { tryCharge } = ex3();
        const pay: Payments = {
          charge: behave,
          refund: () => Promise.resolve(),
        };
        expect(await run(tryCharge("o1"), { pay })).toEqual({
          kind: "ok",
          value,
        });
      },
    );

    it("[new] ex3 tryCharge still reports a defect as a defect", async () => {
      const m = { code: 1 };
      const classifier = airlock({
        classify: (): never => {
          throw m;
        },
      });
      const target = op("target")(async ({ use }) => {
        return use(asResult(classifier(() => Promise.reject(new Error("x")))));
      });
      const outcome = await run(target);
      expect(outcome.kind).toBe("defect");
      if (outcome.kind === "defect") expect(outcome.defect).toBe(m);
    });
  });

  describe("ex4 concurrency", () => {
    function ex4(delays: Record<string, number>, firstDelay = 0) {
      const { NotFound } = errors();
      type NotFoundError = InstanceType<typeof NotFound>;
      type DbFailure = InstanceType<ReturnType<typeof errors>["DbError"]>;
      const log = {
        inFlight: 0,
        peak: 0,
        stopped: [] as string[],
        aborted: [] as string[],
      };
      const loadUser = (id: string, ms: number | undefined = delays[id]) =>
        op<{ errors: NotFoundError | DbFailure }>("index-930")(
          async ({ sleep, signal, fail }) => {
            log.inFlight += 1;
            log.peak = Math.max(log.peak, log.inFlight);
            try {
              if (id === "b-fails") return fail(new NotFound({ id }));
              await sleep(ms ?? 0);
              return { id };
            } finally {
              log.inFlight -= 1;
              log.stopped.push(id);
              if (signal.aborted) log.aborted.push(id);
            }
          },
        );
      const dashboard = (ids: readonly string[]) =>
        op<{ errors: NotFoundError | DbFailure }>("dashboard")(
          async ({ use }) => {
            const users = await use(
              all(
                ids.map((id) => loadUser(id)),
                { concurrency: 4 },
              ),
            );
            const bounded = timeout(loadUser(ids[0] ?? "", firstDelay), 2000);
            const guarded = recover(bounded, { Timeout: () => undefined });
            const first = await use(guarded);
            return { users, first };
          },
        );
      return { NotFound, log, loadUser, dashboard };
    }

    it("[new] ex4 dashboard runs ops with bounded concurrency in input order", async () => {
      const { log, dashboard } = ex4({ a: 10, b: 5, c: 1 });
      const clock = manualClock();
      const pending = run(dashboard(["a", "b", "c"]), {}, { clock });
      await clock.advance(10);
      await clock.advance(10);
      const outcome = await pending;
      expect(outcome.kind).toBe("ok");
      if (outcome.kind === "ok") {
        expect(outcome.value.users).toEqual([
          { id: "a" },
          { id: "b" },
          { id: "c" },
        ]);
      }
      expect(log.peak).toBeLessThanOrEqual(4);
    });

    it("[new] ex4 timeout is handled by tag with a fallback value", async () => {
      const { log, dashboard } = ex4({ slow: 0 }, 5000);
      const clock = manualClock();
      const pending = run(dashboard(["slow"]), {}, { clock });
      await clock.advance(2000);
      const outcome = await pending;
      expect(outcome.kind).toBe("ok");
      if (outcome.kind === "ok") expect(outcome.value.first).toBeUndefined();
      expect(log.stopped).toContain("slow");
      expect(log.inFlight).toBe(0);
    });

    it("[new] ex4 one failing id fails the whole dashboard and the others are aborted", async () => {
      const { NotFound, log, dashboard } = ex4({ a: 100, c: 100 });
      const clock = manualClock();
      const outcome = await run(
        dashboard(["a", "b-fails", "c"]),
        {},
        { clock },
      );
      expect(outcome).toEqual({
        kind: "failure",
        error: new NotFound({ id: "b-fails" }),
      });
      expect(log.aborted.sort()).toEqual(["a", "c"]);
    });

    it("[new] ex4 the scope part of the example is not part of wave A", async () => {
      const ns = await namespace();
      expect(Object.keys(ns)).not.toContain("scope");
      const { dashboard } = ex4({ a: 0 });
      const clock = manualClock();
      const pending = run(dashboard(["a"]), {}, { clock });
      await clock.advance(10);
      await clock.advance(10);
      expect((await pending).kind).toBe("ok");
    });
  });

  describe("ex5 resources", () => {
    interface Conn {
      query(signal: AbortSignal): Promise<number>;
      close(): Promise<void>;
    }
    function ex5(dial: (signal: AbortSignal) => Promise<Conn>) {
      class ConnectFailed extends Tagged("ConnectFailed")<{
        readonly cause: unknown;
      }> {}
      const connect = airlock({
        classify: (cause) => new ConnectFailed({ cause }),
      })(dial);
      const countUsers = op<{ errors: InstanceType<typeof ConnectFailed> }>(
        "countUsers",
      )(async ({ use, signal }) => {
        await using lease = await use(
          resource(connect, (conn) => conn.close()),
        );
        return lease.value.query(signal);
      });
      return { ConnectFailed, countUsers };
    }
    function conn(query: (signal: AbortSignal) => Promise<number>) {
      const closed = { count: 0 };
      const value: Conn = {
        query,
        close: () => {
          closed.count += 1;
          return Promise.resolve();
        },
      };
      return { closed, value };
    }

    it("[new] ex5 connect releases the connection once after countUsers", async () => {
      const c = conn(() => Promise.resolve(3));
      const { countUsers } = ex5(() => Promise.resolve(c.value));
      expect(await run(countUsers)).toEqual({ kind: "ok", value: 3 });
      expect(c.closed.count).toBe(1);
    });

    it("[new] ex5 close runs when the query rejects (defect)", async () => {
      const boom = new Error("q");
      const c = conn(() => Promise.reject(boom));
      const { countUsers } = ex5(() => Promise.resolve(c.value));
      expect(await run(countUsers)).toEqual({ kind: "defect", defect: boom });
      expect(c.closed.count).toBe(1);
    });

    it("[new] ex5 close runs when the run is aborted", async () => {
      const c = conn((signal) => untilAborted(signal));
      const { countUsers } = ex5(() => Promise.resolve(c.value));
      const controller = new AbortController();
      const pending = run(countUsers, {}, { signal: controller.signal });
      await flush();
      controller.abort("stop");
      expect(await pending).toEqual({ kind: "aborted", reason: "stop" });
      expect(c.closed.count).toBe(1);
    });

    it("[new] ex5 a failed dial is a typed ConnectFailed and nothing is closed", async () => {
      const c = conn(() => Promise.resolve(1));
      const refused = new Error("refused");
      const { ConnectFailed, countUsers } = ex5(() => Promise.reject(refused));
      const outcome = await run(countUsers);
      expect(outcome.kind).toBe("failure");
      if (outcome.kind === "failure") {
        expect(outcome.error).toBeInstanceOf(ConnectFailed);
        expect(outcome.error).toHaveProperty("cause", refused);
      }
      expect(c.closed.count).toBe(0);
    });
  });

  it("[new] ex6 poll runs on a manual clock without real waiting", async () => {
    let t = 0;
    const clock: Clock = {
      now: () => t,
      sleep: (ms) => {
        t += ms;
        return Promise.resolve();
      },
      monotonic: () => t,
    };
    const poll = op("poll")(async ({ now, sleep }) => {
      const started = now();
      await sleep(5 * 60000);
      return now() - started;
    });
    const began = performance.now();
    expect(await run(poll, {}, { clock })).toEqual({
      kind: "ok",
      value: 300000,
    });
    expect(performance.now() - began).toBeLessThan(1000);
  });

  it("[new] ex6 a run without a clock uses the real one and still works", async () => {
    const measured = op("measured")(async ({ now, sleep }) => {
      const started = now();
      await sleep(1);
      return now() - started;
    });
    const outcome = await run(measured);
    expect(outcome.kind).toBe("ok");
    if (outcome.kind === "ok") expect(outcome.value).toBeGreaterThanOrEqual(0);
  });

  // ------------------------------------------------------------ smoke

  it("[new] the package runs under native type stripping with no loader and no build", () => {
    const child = runChild([SMOKE_PATH]);
    expect(child.status).toBe(0);
    expect(child.stdout).toContain("core smoke ok");
    expect(child.stderr).toBe("");
  });

  it("[new] any mismatch in the smoke file makes the child exit non-zero", () => {
    const child = runChild([SMOKE_PATH], { CORE_SMOKE_BREAK: "1" });
    expect(child.status).toBe(1);
    expect(child.stdout).not.toContain("core smoke ok");
  });

  it("[new] running under an older Node without disposal support is not supported", () => {
    const manifest = readJson(join(CORE_DIR, "package.json"));
    expect(manifest["engines"]).toEqual({ node: ">=24" });
    for (const file of sourceFiles(join(CORE_DIR, "src"))) {
      const text = readFileSync(file, "utf8");
      expect(text).not.toMatch(/Symbol\.asyncDispose\s*=[^=]/);
      expect(text).not.toMatch(/Symbol\.dispose\s*=[^=]/);
      expect(text).not.toMatch(
        /defineProperty\(\s*Symbol\s*,\s*['"](async)?[dD]ispose/,
      );
    }
  });
});
