/*
Feature: core/unreachable
  As an application author
  I want one call that says "this branch cannot happen" and ends it as a defect
  So that a deliberate defect is visible in code, and the lint rule `no-throw-in-op` can send every other throw to `fail`

  Governing rules: DL-122 (`unreachable()` like Rust `panic!`), DV-03 (a deliberate defect is a defect, never a typed failure), DL-27 (`run` never rejects).

  @DL-122
  Scenario: the entry exports `unreachable`
    When the runtime names of the entry are read
    Then `unreachable` is a function
    And the entry has 26 runtime names, within the budget of 60

  @DL-122
  Scenario: calling it throws a plain Error with the fixed message
    When `unreachable()` is called
    Then it throws an `Error` whose message is `unreachable`
    And the thrown value is not a NamedError and has no extra fields

  @DL-122
  Scenario: the message argument is appended
    When `unreachable('state ' + x)` is called with the text `state 7`
    Then it throws an `Error` whose message is `unreachable: state 7`

  @DL-122 @DV-03
  Scenario: inside an op the throw is a defect
    Given an op `op()('broken')(async () => unreachable('x'))`
    When it runs with `run`
    Then the outcome is `{ kind: 'defect' }` and its `defect` is the Error with message `unreachable: x`
    And `run` does not reject

  @DL-122
  Scenario: the return type is `never`
    Given `const f = (): never => unreachable()` and a switch whose default arm is `return unreachable(String(x))`
    Then both compile, and the switch keeps `x` narrowed to `never` in the default arm
*/
import { describe, expect, it } from "@rstest/core";
import * as core from "../src/index.ts";

type Maybe = Readonly<Record<string, unknown>>;

function exported(): ((message?: string) => never) | undefined {
  const candidate = (core as Maybe)["unreachable"];
  return typeof candidate === "function"
    ? (candidate as (message?: string) => never)
    : undefined;
}

function callOf(): (message?: string) => never {
  const fn = exported();
  if (fn === undefined)
    throw new Error("unreachable is not exported by the entry");
  return fn;
}

describe("core/unreachable", () => {
  it("[DL-122] the entry exports unreachable", () => {
    expect(typeof (core as Maybe)["unreachable"]).toBe("function");
  });

  it("[DL-122] the entry has 26 runtime names, within the budget of 60", () => {
    const count = Object.keys(core).length;
    expect(count).toBe(26);
    expect(count).toBeLessThanOrEqual(60);
  });

  it("[DL-122] calling it throws a plain Error with the fixed message", () => {
    const unreachable = callOf();
    let caught: unknown;
    try {
      unreachable();
    } catch (thrown) {
      caught = thrown;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toBe("unreachable");
    expect((caught as Error).name).toBe("Error");
    expect(Object.keys(caught as Error)).toEqual([]);
  });

  it("[DL-122] the message argument is appended", () => {
    const unreachable = callOf();
    expect(() => unreachable("state 7")).toThrow(
      new Error("unreachable: state 7"),
    );
  });

  it("[DL-122] [DV-03] inside an op the throw is a defect and run does not reject", async () => {
    const unreachable = callOf();
    const broken = core.op("broken")(async () => unreachable("x"));
    const outcome = await core.run(broken);
    expect(outcome.kind).toBe("defect");
    if (outcome.kind !== "defect") return;
    expect(outcome.defect).toBeInstanceOf(Error);
    expect((outcome.defect as Error).message).toBe("unreachable: x");
  });

  it("[DL-122] the return type is never", () => {
    const typed = (): never => core.unreachable();
    const arm = (x: "a" | "b"): number => {
      switch (x) {
        case "a":
          return 1;
        case "b":
          return 2;
        default:
          return core.unreachable(String(x satisfies never));
      }
    };
    expect(exported()).toBeDefined();
    expect(typeof typed).toBe("function");
    expect(arm("a")).toBe(1);
  });
});
