import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { runGates } from '../src/gates.ts';
import { setup } from './support/gate-bench.ts';

describe('gate times: unit tests generated from this BDD description: Given gate deps with a time table, When a gate command runs, Then the exec gets the limit and the hang check of the gate from the table, and the default table gives 120 and 5 minutes', () => {
  it('[GTM-01] the default table gives every gate command the limit of 120 minutes and the hang check of 5 minutes (valid)', async () => {
    const made = setup();
    await run(runGates(made.deps, made.input));
    expect(made.exec.calls.length).toBeGreaterThan(0);
    expect(new Set(made.exec.calls.map((call) => call.timeout))).toStrictEqual(
      new Set([7_200_000]),
    );
    expect(new Set(made.exec.calls.map((call) => call.hang?.checkMs))).toStrictEqual(
      new Set([300_000]),
    );
  });

  it('[GTM-02] a table with the times of a gate changes the limit and the hang check of its commands only (valid, exceptional)', async () => {
    const made = setup();
    const asked: string[] = [];
    const deps = {
      ...made.deps,
      times: (gate: string) => {
        asked.push(gate);
        return gate === 'preflight'
          ? { limitMinutes: 90, hangMinutes: 15 }
          : { limitMinutes: 120, hangMinutes: 5 };
      },
    };
    await run(runGates(deps, made.input));
    const preflight = made.exec.calls.filter(
      (call) => call.logFile?.includes('preflight') === true,
    );
    expect(asked).toContain('preflight');
    expect(preflight.length).toBeGreaterThan(0);
    expect(preflight.map((call) => [call.timeout, call.hang?.checkMs])).toStrictEqual(
      preflight.map(() => [5_400_000, 900_000]),
    );
    const others = made.exec.calls.filter((call) => call.logFile?.includes('preflight') !== true);
    expect(new Set(others.map((call) => call.timeout))).toStrictEqual(new Set([7_200_000]));
  });
});
