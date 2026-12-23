import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { DEFAULT_START_CHECKS } from '@better-effect/zf-model';
import type { StartChecksConfig } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import { sampleConfig } from '@better-effect/zf-testkit';
import { limitsOf, limitText } from '../src/check-line.ts';
import { runChecks } from '../src/checks.ts';
import type { CheckLine, MachineReport } from '../src/checks.ts';
import { SHORT_CHECKS, world } from './support/check-world.ts';
import type { World } from './support/check-world.ts';

const FLUSHES = 10;
const SECOND = 1000;

async function driven(w: World, step: Op<MachineReport>, seconds: number): Promise<MachineReport> {
  const pending = run(step, {}, { clock: w.clock });
  for (let at = 0; at < seconds; at += 1) {
    for (let count = 0; count < FLUSHES; count += 1) await w.clock.advance(0);
    await w.clock.advance(SECOND);
  }
  for (let count = 0; count < FLUSHES; count += 1) await w.clock.advance(0);
  const done = await pending;
  return done.kind === 'ok' ? done.value : unreachable(`expected ok, got ${done.kind}`);
}

function lineOf(report: MachineReport, id: string): CheckLine {
  return report.lines.find((line) => line.id === id) ?? unreachable(`no line ${id}`);
}

function after<A>(seconds: number, answer: A): Op<A> {
  return op('after')(async (ctx) => {
    await ctx.sleep(seconds * SECOND);
    return answer;
  });
}

function turns<A>(calls: { count: number }, first: Op<A>, later: Op<A>): Op<A> {
  return op('turns')(async (ctx) => {
    calls.count += 1;
    return ctx.use(calls.count === 1 ? first : later);
  });
}

function withChecks(w: World, startChecks: Partial<StartChecksConfig>): World {
  return {
    ...w,
    input: {
      ...w.input,
      config: { ...w.input.config, startChecks: { ...SHORT_CHECKS, ...startChecks } },
    },
  };
}

describe('start check limits: unit tests generated from this BDD description: Given the config key startChecks with a limit for the checks, one for the fetch and one for the telemetry, and a number of retries, When a start check is slow on a loaded machine, Then the fetch may take its own limit, a late check runs again as often as the retries say and then fails with the limit in its line, and a config with no key uses the larger defaults of 60 s, 180 s, 90 s and one retry', () => {
  it('[AD-SCL-01] a fetch of 40 s passes with fetchSeconds 60 although the other checks stop at 20 s (valid)', async () => {
    const w = withChecks(world(), { fetchSeconds: 60 });
    const slowGit = {
      ...w.git,
      fetch: () =>
        op('slow-fetch')(async (ctx) => {
          await ctx.sleep(40 * SECOND);
        }),
    };
    const report = await driven(w, runChecks(w.input, { ...w.deps, git: slowGit }), 45);
    expect(lineOf(report, '5')).toMatchObject({ level: 'OK', detail: 'done' });
  });

  it('[AD-SCL-02] a fetch that never ends fails with the fetch limit in the line (exceptional)', async () => {
    const w = withChecks(world(), { fetchSeconds: 30 });
    const hung = { ...w.git, fetch: () => after(3600, undefined) };
    const report = await driven(w, runChecks(w.input, { ...w.deps, git: hung }), 40);
    expect(lineOf(report, '5')).toMatchObject({
      level: 'FAIL',
      stops: true,
      detail: 'fetch did not answer in 30 s',
    });
  });

  it('[AD-SCL-03] a check that is late once and answers on the retry passes (valid)', async () => {
    const w = withChecks(world(), { retries: 1 });
    const calls = { count: 0 };
    const tracker = {
      ...w.tracker,
      login: () => turns(calls, after(3600, 'octo'), after(1, 'octo')),
    };
    const report = await driven(w, runChecks(w.input, { ...w.deps, tracker }), 25);
    expect(lineOf(report, '3')).toMatchObject({ level: 'OK', detail: 'octo' });
    expect(calls.count).toBe(2);
  });

  it('[AD-SCL-04] a check that is late on every try fails after the retries and the line names the limit (invalid)', async () => {
    const w = withChecks(world(), { retries: 2 });
    const calls = { count: 0 };
    const tracker = {
      ...w.tracker,
      login: () =>
        op('counted')(async (ctx) => {
          calls.count += 1;
          return ctx.use(after(3600, 'octo'));
        }),
    };
    const report = await driven(w, runChecks(w.input, { ...w.deps, tracker }), 65);
    expect(lineOf(report, '3').detail).toBe('gh login did not answer in 20 s');
    expect(calls.count).toBe(3);
  });

  it('[AD-SCL-05] a harness probe uses the general limit and one late probe is retried (exceptional)', async () => {
    const w = withChecks(world(), { retries: 1, limitSeconds: 30 });
    const calls = { count: 0 };
    const harnesses = w.harnesses.map((harness) =>
      harness.id === 'claude'
        ? {
            ...harness,
            install: {
              ...harness.install,
              installed: () => turns(calls, after(3600, undefined), after(1, '1.0.0')),
            },
          }
        : harness,
    );
    const report = await driven(
      w,
      runChecks(w.input, { ...w.deps, harnesses: () => harnesses }),
      40,
    );
    expect(report.usable.map((entry) => entry.harness.id)).toContain('claude');
    expect(calls.count).toBe(2);
  });

  it('[AD-SCL-06] a telemetry check that is late once passes on the retry and runs no setup (exceptional)', async () => {
    const w = withChecks(world(), { retries: 1 });
    const calls = { count: 0 };
    const exec: Exec = (input) => {
      if (input.command === 'bash') {
        return turns(
          calls,
          after(3600, { code: 0, stdout: '', stderr: '' }),
          after(1, { code: 0, stdout: 'OK   logs\n', stderr: '' }),
        );
      }
      return w.exec(input);
    };
    const report = await driven(w, runChecks(w.input, { ...w.deps, exec }), 30);
    expect(lineOf(report, '13').level).toBe('OK');
    expect(calls.count).toBe(2);
  });

  it('[AD-SCL-07] a config with no startChecks key gives 60 s, 180 s, 90 s and one retry, and the text shows the seconds (valid)', () => {
    const limits = limitsOf(sampleConfig());
    expect(limits.general).toStrictEqual({ ms: 60_000, retries: 1 });
    expect(limits.fetch).toStrictEqual({ ms: 180_000, retries: 1 });
    expect(limits.telemetry).toStrictEqual({ ms: 90_000, retries: 1 });
    expect(DEFAULT_START_CHECKS.retries).toBe(1);
    expect(limitText(limits.fetch)).toBe('180 s');
    expect(limitText()).toBe('20 s');
  });

  it('[AD-SCL-08] a config with retries 0 and a long fetch limit keeps no second try (invalid)', () => {
    const limits = limitsOf({
      startChecks: { limitSeconds: 5, fetchSeconds: 600, telemetrySeconds: 9, retries: 0 },
    });
    expect(limits.fetch).toStrictEqual({ ms: 600_000, retries: 0 });
    expect(limits.general.ms).toBe(5000);
  });
});
