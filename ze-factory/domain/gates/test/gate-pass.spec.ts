import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { MAX_FAILED_RUNS, memoryPassStore } from '../src/gate-pass-memory.ts';
import type { GateFailure } from '../src/gate-pass-memory.ts';
import {
  CACHED_GATES,
  MAX_PASSES,
  PASS_MAX_AGE_MS,
  configHashOf,
  foundPass,
  passConfigOf,
  passedEarlierLine,
  withPass,
} from '../src/gate-pass.ts';
import type { GatePass } from '../src/gate-pass.ts';
import { GATE_COMMANDS } from '../src/gate-parse.ts';

const NOW = 1_800_000_000_000;

function failureOf(patch: Partial<GateFailure> = {}): GateFailure {
  return {
    runID: 'run-7',
    head: 'h1',
    base: 'b1',
    expectedRedFailures: false,
    gate: 'lint',
    findings: [{ what: 'a rule broke', logs: ['/l/lint.log'], exit: '1' }],
    at: '2026-12-22T10:00:00.000Z',
    ...patch,
  };
}

function passOf(patch: Partial<GatePass> = {}): GatePass {
  return {
    gate: 'vocabulary',
    config: 'c1',
    head: 'h1',
    base: 'b1',
    modules: 'm1',
    runner: 'r1',
    passedAt: NOW,
    issue: 7,
    runId: 'run-7',
    ...patch,
  };
}

describe('gate pass: unit tests generated from this BDD description: Given the pure part of the gate pass cache, When the config is hashed and the passes are found, and added, Then the config hash tells the commands and the preflight state apart, a pass is found only by the whole key, and the list keeps at most 300 fresh passes', () => {
  it('[GPS-11] the config hash is stable for the same command and differs for another command or another extra value (valid)', () => {
    const one = configHashOf(['pnpm', 'preflight'], { state: 'green', expectedRedFailures: false });
    expect(one).toMatch(/^[0-9a-f]{64}$/u);
    expect(
      configHashOf(['pnpm', 'preflight'], { state: 'green', expectedRedFailures: false }),
    ).toBe(one);
    expect(
      configHashOf(['pnpm', 'preflight'], { state: 'red', expectedRedFailures: false }),
    ).not.toBe(one);
    expect(
      configHashOf(['pnpm', 'preflight'], { state: 'green', expectedRedFailures: true }),
    ).not.toBe(one);
    expect(
      configHashOf(['pnpm', 'other'], { state: 'green', expectedRedFailures: false }),
    ).not.toBe(one);
    expect(configHashOf(['pnpm', 'x'])).toBe(configHashOf(['pnpm', 'x'], {}));
  });

  it('[GPS-12] only the cached gates have a config: the others have none, and the state and the red expectation count for the preflight and red-proof only (valid, invalid)', () => {
    const commands = { preflight: ['pnpm', 'preflight'] };
    const input = { state: 'green', expectedRedFailures: false, commands } as const;
    const other = { state: 'red', expectedRedFailures: true, commands } as const;
    const stated = ['preflight', 'red-proof'];
    for (const name of CACHED_GATES.filter((cached) => cached !== 'clean-room')) {
      expect(stated.includes(name) || GATE_COMMANDS[name] !== undefined).toBe(true);
      expect(passConfigOf(name, input) !== undefined).toBe(true);
      expect(passConfigOf(name, input) === passConfigOf(name, other)).toBe(!stated.includes(name));
    }
    expect(passConfigOf('red-proof', input)).not.toBe(passConfigOf('preflight', input));
    for (const name of [
      'clean-tree',
      'has-commits',
      'remote-moved',
      'red-scope',
      'clean-room',
    ] as const) {
      expect(passConfigOf(name, input)).toBeUndefined();
    }
    const room = { ...input, commands: { ...commands, cleanRoom: ['node', 'clean-room'] } };
    const inRun = passConfigOf('clean-room', {
      ...room,
      cleanRoom: { clone: 'c1', upstream: 'u1', runID: 'r1' },
    });
    expect(inRun).toBeDefined();
    expect(
      passConfigOf('clean-room', {
        ...room,
        cleanRoom: { clone: 'c1', upstream: 'u1', runID: 'r2' },
      }),
    ).not.toBe(inRun);
    expect(Object.keys(GATE_COMMANDS).toSorted()).toStrictEqual([
      'api-report',
      'green-repository',
      'lint-types',
      'red-coverage',
      'red-lint-types',
      'red-repository',
      'repo-checks',
      'vocabulary',
    ]);
  });

  it('[GPS-11B] the preflight config hash follows the configured command (valid, invalid)', () => {
    const base = { state: 'green', expectedRedFailures: false } as const;
    const pinned = passConfigOf('preflight', {
      ...base,
      commands: { preflight: ['node', 'main.ts'] },
    });
    expect(pinned).toBe(
      passConfigOf('preflight', { ...base, commands: { preflight: ['node', 'main.ts'] } }),
    );
    expect(pinned).not.toBe(
      passConfigOf('preflight', { ...base, commands: { preflight: ['pnpm', 'preflight'] } }),
    );
  });

  it('[GPS-13] a pass is found by the gate, the config, the head, the base, the installed state and the runner together, and by nothing less (valid, invalid)', () => {
    const passes = [passOf()];
    const key = {
      gate: 'vocabulary',
      config: 'c1',
      head: 'h1',
      base: 'b1',
      modules: 'm1',
      runner: 'r1',
    } as const;
    expect(foundPass(passes, key)).toBe(passes[0]);
    for (const miss of [
      { gate: 'preflight' },
      { config: 'c2' },
      { head: 'h2' },
      { base: 'b2' },
      { modules: 'm2' },
      { runner: 'r2' },
    ] as const) {
      expect(foundPass(passes, { ...key, ...miss })).toBeUndefined();
    }
    expect(foundPass([], key)).toBeUndefined();
  });

  it('[GPS-14] a new pass replaces the pass of the same key, old passes are dropped after 14 days and the list keeps at most 300 of the newest (valid)', () => {
    const replaced = withPass([passOf({ passedAt: NOW - 5, issue: 1 })], passOf({ issue: 2 }), NOW);
    expect(replaced.map((pass) => pass.issue)).toStrictEqual([2]);
    const aged = withPass(
      [
        passOf({ head: 'old', passedAt: NOW - PASS_MAX_AGE_MS - 1 }),
        passOf({ head: 'edge', passedAt: NOW - PASS_MAX_AGE_MS }),
      ],
      passOf({ head: 'new' }),
      NOW,
    );
    expect(aged.map((pass) => pass.head)).toStrictEqual(['edge', 'new']);
    const many = Array.from({ length: MAX_PASSES + 20 }, (_, at) =>
      passOf({ head: `h${String(at)}` }),
    );
    const kept = withPass(many, passOf({ head: 'last' }), NOW);
    expect(kept).toHaveLength(MAX_PASSES);
    expect(kept.at(-1)?.head).toBe('last');
    expect(kept[0]?.head).toBe('h21');
  });

  it('[GPS-17] the note of a pass names the gate and the time in ISO form (valid)', () => {
    expect(passedEarlierLine(passOf({ gate: 'preflight', passedAt: 0 }))).toBe(
      'preflight: passed earlier at 1970-01-01T00:00:00.000Z',
    );
  });

  it('[GPS-18] the memory store returns what it was given, replaces the pass of the same key and starts empty (valid)', async () => {
    const store = memoryPassStore();
    expect(await run(store.read())).toStrictEqual({ kind: 'ok', value: [] });
    await run(store.save(passOf({ issue: 1 }), NOW));
    await run(store.save(passOf({ issue: 2 }), NOW));
    await run(store.save(passOf({ head: 'h2' }), NOW));
    const read = await run(store.read());
    expect(read.kind === 'ok' ? read.value.map((pass) => pass.issue) : []).toStrictEqual([2, 7]);
    expect(await run(memoryPassStore().read())).toStrictEqual({ kind: 'ok', value: [] });
  });

  it('[GPS-30] the memory store gives back the last failure of a run and replaces it by a newer one of the same run (valid)', async () => {
    const store = memoryPassStore();
    await run(store.saveFailure(failureOf()));
    expect(await run(store.lastFailure('run-7'))).toStrictEqual({
      kind: 'ok',
      value: failureOf(),
    });
    await run(store.saveFailure(failureOf({ gate: 'tests', head: 'h2' })));
    expect(await run(store.lastFailure('run-7'))).toStrictEqual({
      kind: 'ok',
      value: failureOf({ gate: 'tests', head: 'h2' }),
    });
  });

  it('[GPS-31] the memory store gives undefined for a run with no failure, and failures do not mix runs or reach the passes (invalid)', async () => {
    const store = memoryPassStore();
    await run(store.saveFailure(failureOf({ runID: 'run-8' })));
    expect(await run(store.lastFailure('run-7'))).toStrictEqual({ kind: 'ok', value: undefined });
    expect(await run(store.lastFailure('run-8'))).toStrictEqual({
      kind: 'ok',
      value: failureOf({ runID: 'run-8' }),
    });
    expect(await run(store.read())).toStrictEqual({ kind: 'ok', value: [] });
  });

  it('[GPS-32] the memory store keeps the failures of at most 50 runs and drops the oldest run first (exceptional)', async () => {
    expect(MAX_FAILED_RUNS).toBe(50);
    const store = memoryPassStore();
    for (let at = 0; at < MAX_FAILED_RUNS + 3; at += 1) {
      await run(store.saveFailure(failureOf({ runID: `run-${String(at)}` })));
    }
    expect(await run(store.lastFailure('run-0'))).toStrictEqual({ kind: 'ok', value: undefined });
    expect(await run(store.lastFailure('run-2'))).toStrictEqual({ kind: 'ok', value: undefined });
    expect(await run(store.lastFailure('run-3'))).toStrictEqual({
      kind: 'ok',
      value: failureOf({ runID: 'run-3' }),
    });
    expect(await run(store.lastFailure('run-52'))).toStrictEqual({
      kind: 'ok',
      value: failureOf({ runID: 'run-52' }),
    });
    await run(store.saveFailure(failureOf({ runID: 'run-3', gate: 'tests' })));
    await run(store.saveFailure(failureOf({ runID: 'run-53' })));
    expect(await run(store.lastFailure('run-3'))).toStrictEqual({
      kind: 'ok',
      value: failureOf({ runID: 'run-3', gate: 'tests' }),
    });
    expect(await run(store.lastFailure('run-4'))).toStrictEqual({ kind: 'ok', value: undefined });
  });
});
