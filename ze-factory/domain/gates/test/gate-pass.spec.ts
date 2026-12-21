import { describe, expect, it } from '@rstest/core';
import {
  CACHED_GATES,
  MAX_PASSES,
  PASS_MAX_AGE_MS,
  configHashOf,
  decodePasses,
  encodePasses,
  foundPass,
  passConfigOf,
  passedEarlierLine,
  withPass,
} from '../src/gate-pass.ts';
import type { GatePass } from '../src/gate-pass.ts';
import { GATE_COMMANDS } from '../src/gate-parse.ts';

const NOW = 1_800_000_000_000;

function passOf(patch: Partial<GatePass> = {}): GatePass {
  return {
    gate: 'vocabulary',
    config: 'c1',
    head: 'h1',
    base: 'b1',
    runner: 'r1',
    passedAt: NOW,
    issue: 7,
    runId: 'run-7',
    ...patch,
  };
}

describe('gate pass: unit tests generated from this BDD description: Given the pure part of the gate pass cache, When the config is hashed and the passes are found, added, encoded and decoded, Then the config hash tells the commands and the preflight state apart, a pass is found only by the whole key, the list keeps at most 300 fresh passes, bad text decodes to nothing, and the file text is readable JSON', () => {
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

  it('[GPS-12] only the four cached gates have a config: the others have none, and the state and the red expectation count for the preflight only (valid, invalid)', () => {
    const input = { state: 'green', expectedRedFailures: false } as const;
    const other = { state: 'red', expectedRedFailures: true } as const;
    for (const name of CACHED_GATES) {
      expect(GATE_COMMANDS[name]).toBeDefined();
      expect(passConfigOf(name, input) !== undefined).toBe(true);
      expect(passConfigOf(name, input) === passConfigOf(name, other)).toBe(name !== 'preflight');
    }
    for (const name of [
      'clean-tree',
      'has-commits',
      'remote-moved',
      'red-scope',
      'clean-room',
    ] as const) {
      expect(passConfigOf(name, input)).toBeUndefined();
    }
    expect(Object.keys(GATE_COMMANDS).toSorted()).toStrictEqual([...CACHED_GATES].toSorted());
  });

  it('[GPS-13] a pass is found by the gate, the config, the head, the base and the runner together, and by nothing less (valid, invalid)', () => {
    const passes = [passOf()];
    const key = { gate: 'vocabulary', config: 'c1', head: 'h1', base: 'b1', runner: 'r1' } as const;
    expect(foundPass(passes, key)).toBe(passes[0]);
    for (const miss of [
      { gate: 'preflight' },
      { config: 'c2' },
      { head: 'h2' },
      { base: 'b2' },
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

  it('[GPS-15] the file text is JSON with two spaces and a version, and decoding it gives the passes back (valid)', () => {
    const passes = [passOf(), passOf({ gate: 'preflight', head: 'h2' })];
    const text = encodePasses(passes);
    expect(text.startsWith('{\n  "version": 1,\n  "passes": [\n')).toBe(true);
    expect(text.endsWith('\n')).toBe(true);
    expect(decodePasses(text)).toStrictEqual(passes);
  });

  it('[GPS-16] text that is missing, no JSON, of another version, without a list, or with broken entries decodes to nothing or to the good entries only (invalid, exceptional)', () => {
    expect(decodePasses(undefined)).toStrictEqual([]);
    expect(decodePasses('')).toStrictEqual([]);
    expect(decodePasses('{"version":1,"passes":')).toStrictEqual([]);
    expect(decodePasses('[]')).toStrictEqual([]);
    expect(decodePasses('{"version":2,"passes":[]}')).toStrictEqual([]);
    expect(decodePasses('{"version":1}')).toStrictEqual([]);
    const text = JSON.stringify({
      version: 1,
      passes: [passOf(), { ...passOf(), gate: 'red-scope' }, { ...passOf(), head: 4 }, 'x', null],
    });
    expect(decodePasses(text)).toStrictEqual([passOf()]);
  });

  it('[GPS-17] the note of a pass names the gate and the time in ISO form (valid)', () => {
    expect(passedEarlierLine(passOf({ gate: 'preflight', passedAt: 0 }))).toBe(
      'preflight: passed earlier at 1970-01-01T00:00:00.000Z',
    );
  });
});
