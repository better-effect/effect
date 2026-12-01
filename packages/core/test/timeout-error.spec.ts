/*
Feature: core/timeout-error
  As an application author
  I want the failure that `timeout` produces to be named `TimeoutError` and to say how long it waited
  So that it reads like the platform's own timeout error, is told apart by `name` and is easy to match

  Governing rules: DL-114 (`Timeout` becomes `TimeoutError { ms }`), D-03 (the deadline failure is typed),
  S-core-20 (failures are told apart by `name`), DL-123 (the factory is `NamedError`; this feature does not depend
  on that rename, it reads the name only through the instance). Core keeps no alias under the old name: nothing is
  published.

  Scenario: core exports TimeoutError and no longer exports Timeout
    When I list the runtime exports of the core entry point
    Then the list holds "TimeoutError"
    And the list holds no "Timeout"

  Scenario: a TimeoutError names its duration
    When I build new TimeoutError({ ms: 1500 })
    Then it is an instance of Error and of TimeoutError
    And its name is "TimeoutError" and its ms is 1500
    And it has no _tag property

  Scenario: the default message states the duration
    When I build new TimeoutError({ ms: 1500 })
    Then its message is "timed out after 1500 ms"
    And its stack starts with "TimeoutError"

  Scenario: an own message wins over the default
    When I build new TimeoutError({ ms: 5, message: "gave up" })
    Then its message is "gave up" and its ms is 5

  Scenario: wire form
    Given t = new TimeoutError({ ms: 1500 })
    Then t.toJSON() deep-equals { name: "TimeoutError", ms: 1500 }
    And JSON.stringify(t) is '{"name":"TimeoutError","ms":1500}'

  Scenario: a deadline that passes first ends the op with a TimeoutError
    Given a slow op under timeout(op, 20) and a manual clock
    When the clock advances by 20 ms
    Then the outcome is a failure whose error is a TimeoutError with name "TimeoutError" and ms 20

  Scenario: the signal of the timed op is aborted with a TimeoutError
    Given a timed op that records the reason of its abort
    When the deadline passes
    Then the recorded reason is a TimeoutError whose ms is the configured limit

  Scenario: recover handles the failure by the new name
    Given recover(timeout(slow, 20), { TimeoutError: (e) => e.ms })
    When the clock advances by 20 ms
    Then the outcome is ok with value 20

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from "@rstest/core";
import { op } from "../src/op.ts";
import { recover } from "../src/recover.ts";
import { run } from "../src/run.ts";
import { settle } from "../src/outcome.ts";
import { timeout } from "../src/timeout.ts";
import type { Op, RunContext } from "../src/types.ts";
import { manualClock } from "./support/manual-clock.ts";
import { delayed, early, flushAll } from "./support/ops.ts";

const SPEC_TIMEOUT_MS = 3000;

/**
 * The class is read through a dynamic import so that this file compiles before the rename. Until DL-114 is built
 * the export is missing and every test fails on the missing name, which is the reason this spec exists.
 */
async function loadClass(): Promise<
  new (fields: { readonly ms: number; readonly message?: string }) => Error
> {
  const loaded: Record<string, unknown> = await import("../src/index.ts");
  const found = loaded["TimeoutError"];
  if (typeof found !== "function") {
    throw new Error("core does not export TimeoutError");
  }
  return found as new (fields: {
    readonly ms: number;
    readonly message?: string;
  }) => Error;
}

async function started<A, E>(target: Op<A, E>, ctx?: RunContext) {
  const pending = early(run(target, {}, ctx));
  await flushAll();
  return pending;
}

describe("core/timeout-error", () => {
  it("[DL-114] core exports TimeoutError and no longer exports Timeout", async () => {
    const loaded: Record<string, unknown> = await import("../src/index.ts");
    const names = Object.keys(loaded);
    expect(names).toContain("TimeoutError");
    expect(names).not.toContain("Timeout");
  });

  it("[DL-114] a TimeoutError names its duration", async () => {
    const TimeoutError = await loadClass();
    const error = new TimeoutError({ ms: 1500 });
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(TimeoutError);
    expect(error.name).toBe("TimeoutError");
    expect(Reflect.get(error, "ms")).toBe(1500);
    expect(Reflect.has(error, "_tag")).toBe(false);
  });

  it("[DL-114] the default message states the duration", async () => {
    const TimeoutError = await loadClass();
    const error = new TimeoutError({ ms: 1500 });
    expect(error.message).toBe("timed out after 1500 ms");
    expect(error.stack?.startsWith("TimeoutError")).toBe(true);
  });

  it("[DL-114] an own message wins over the default", async () => {
    const TimeoutError = await loadClass();
    const error = new TimeoutError({ ms: 5, message: "gave up" });
    expect(error.message).toBe("gave up");
    expect(Reflect.get(error, "ms")).toBe(5);
  });

  it("[DL-114] wire form", async () => {
    const TimeoutError = await loadClass();
    const error = new TimeoutError({ ms: 1500 });
    expect(Reflect.apply(Reflect.get(error, "toJSON"), error, [])).toEqual({
      name: "TimeoutError",
      ms: 1500,
    });
    expect(JSON.stringify(error)).toBe('{"name":"TimeoutError","ms":1500}');
  });

  it(
    "[DL-114] a deadline that passes first ends the op with a TimeoutError",
    async () => {
      const TimeoutError = await loadClass();
      const clock = manualClock();
      const pending = await started(timeout(delayed(60_000, "slow"), 20), {
        clock,
      });
      await clock.advance(20);
      const outcome = await pending;
      expect(outcome.kind).toBe("failure");
      if (outcome.kind !== "failure") return;
      expect(outcome.error).toBeInstanceOf(TimeoutError);
      expect(outcome.error).toMatchObject({ name: "TimeoutError", ms: 20 });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    "[DL-114] the signal of the timed op is aborted with a TimeoutError",
    async () => {
      const TimeoutError = await loadClass();
      const clock = manualClock();
      const reasons: unknown[] = [];
      const watching = op("timeout-error-watch")(async (ctx) => {
        try {
          await ctx.sleep(60_000);
        } catch (thrown) {
          reasons.push(thrown);
          throw thrown;
        }
      });
      const pending = await started(settle(timeout(watching, 50)), { clock });
      await clock.advance(50);
      await pending;
      expect(reasons[0]).toBeInstanceOf(TimeoutError);
      expect(reasons[0]).toMatchObject({ name: "TimeoutError", ms: 50 });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    "[DL-114] recover handles the failure by the new name",
    async () => {
      await loadClass();
      const clock = manualClock();
      const recovered = recover(timeout(delayed(60_000, "slow"), 20), {
        TimeoutError: (error) => error.ms,
      });
      const pending = await started(recovered, { clock });
      await clock.advance(20);
      expect(await pending).toEqual({ kind: "ok", value: 20 });
    },
    SPEC_TIMEOUT_MS,
  );
});
