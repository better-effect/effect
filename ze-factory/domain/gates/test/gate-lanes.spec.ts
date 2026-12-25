import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ExecError } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';
import type { ExecRule } from '@better-effect/zf-testkit';
import { firstFound, lanePlanOf } from '../src/gate-lanes.ts';
import { gatesOf } from '../src/gate-parse.ts';
import { runGates } from '../src/gates.ts';
import type { GateDeps, GateResult } from '../src/gates.ts';
import { gate, gateNamesOf, setup } from './support/gate-bench.ts';

const LANES: NonNullable<GateDeps['lanes']> = [['clean-room'], ['api-report', 'vocabulary']];
const LOCAL = [
  'clean-tree',
  'has-commits',
  'remote-moved',
  'main-merge',
  'frozen-paths',
  'clean-room',
  'vocabulary',
  'api-report',
];
const TURNS = 50;

async function turns(): Promise<void> {
  for (let turn = 0; turn < TURNS; turn += 1) await Promise.resolve();
}

function shown(name: string, code: number): ExecRule {
  return {
    match: ['pnpm', 'nx', 'run-many', '-t', name],
    output: {
      code,
      stdout: ` NX   Running target ${name} failed\nFailed tasks:\n- tools:${name}`,
    },
  };
}

function watched(inner: Exec, slow: (input: ExecInput) => boolean) {
  const open = new Set<string>();
  const seen: string[][] = [];
  const cut: string[] = [];
  const exec: Exec = (input) =>
    op<{ errors: ExecError }>('watched-exec')(async (ctx): Promise<ExecOutput> => {
      const name = input.gate ?? 'none';
      open.add(name);
      seen.push([...open].toSorted((one, two) => one.localeCompare(two)));
      try {
        await turns();
        if (slow(input)) await ctx.sleep(60_000);
        return await ctx.use(inner(input));
      } finally {
        if (ctx.signal.aborted) cut.push(name);
        open.delete(name);
      }
    });
  return { exec, seen, cut };
}

async function gated(
  lanes: GateDeps['lanes'],
  rules: readonly ExecRule[] = [],
  slow: (input: ExecInput) => boolean = () => false,
) {
  const made = setup({ rules, input: { localGates: LOCAL } });
  const { exec, seen, cut } = watched(made.deps.exec, slow);
  const deps: GateDeps = { ...made.deps, exec, ...(lanes === undefined ? {} : { lanes }) };
  const outcome = await run(runGates(deps, made.input));
  const result: GateResult =
    outcome.kind === 'ok' ? outcome.value : { kind: 'failed', cause: outcome.kind };
  return { result, seen, cut, names: gateNamesOf(made) };
}

function answers(value: string | undefined): Op<string | undefined> {
  return op('answers')(async () => Promise.resolve(value));
}

describe('the lanes of the gates: unit tests generated from this BDD description: Given a list of lanes of gate names, When the runner plans and runs the gates of a stage, Then the gates that no lane names run first in the order of the stage and a lane keeps its own order (GLA-01), no list keeps the gates in one row (GLA-02), a gate that only reads runs beside a gate that writes the tree while two gates that write the tree never run together (GLA-03), the first gate that fails ends the round and stops the others (GLA-04), a gate that fails before the lanes starts no lane (GLA-05), and the first found value wins, no value gives none and a defect is not lost (GLA-06)', () => {
  it('[GLA-01] the gates outside the lanes come first in the order of the stage, a lane keeps its own order, and a name that the stage lacks is left out (valid, invalid)', () => {
    const red = gatesOf('red');
    expect(lanePlanOf(red, [['vocabulary', 'clean-room'], ['api-report'], ['nope']])).toStrictEqual(
      {
        before: red.filter((name) => name !== 'vocabulary' && name !== 'clean-room'),
        lanes: [['vocabulary', 'clean-room']],
      },
    );
    expect(lanePlanOf(red, [['vocabulary'], ['vocabulary']]).lanes).toStrictEqual([['vocabulary']]);
  });

  it('[GLA-02] no list of lanes keeps every gate in one row, and one gate runs at a time (exceptional)', async () => {
    expect(lanePlanOf(gatesOf('green'))).toStrictEqual({ before: gatesOf('green'), lanes: [] });
    const { result, seen, names } = await gated(undefined);
    expect(result.kind).toBe('pass');
    expect(names).toStrictEqual(['clean-room', 'vocabulary', 'api-report']);
    expect(seen.every((open) => open.length === 1)).toBe(true);
  });

  it('[GLA-03] the clean room runs beside a gate that writes the tree, and two gates that write the tree never run together, also from two lanes (valid)', async () => {
    const beside = await gated(LANES);
    expect(beside.result.kind).toBe('pass');
    expect(beside.seen).toContainEqual(['api-report', 'clean-room']);
    const apart = await gated([['clean-room'], ['api-report'], ['vocabulary']]);
    expect(apart.result.kind).toBe('pass');
    expect(apart.names.toSorted((one, two) => one.localeCompare(two))).toStrictEqual([
      'api-report',
      'clean-room',
      'vocabulary',
    ]);
    const writers = apart.seen.map((open) => open.filter((name) => name !== 'clean-room'));
    expect(writers.every((open) => open.length <= 1)).toBe(true);
  });

  it('[GLA-04] the first gate that fails ends the round and stops a gate that still runs in another lane (invalid)', async () => {
    const { result, cut } = await gated(
      LANES,
      [shown('vocabulary', 1)],
      (input) => input.gate === 'clean-room',
    );
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'vocabulary' });
    expect(cut).toStrictEqual(['clean-room']);
  });

  it('[GLA-05] a gate that fails before the lanes starts no gate of a lane (invalid)', async () => {
    const { result, s } = await gate({ git: { commits: 0 }, lanes: LANES });
    expect(result.kind).not.toBe('pass');
    expect(gateNamesOf(s)).toStrictEqual([]);
  });

  it('[GLA-06] the first found value wins, no value gives none, no work gives none, and a defect ends the wait (valid, exceptional)', async () => {
    expect(await run(firstFound([answers(undefined), answers('b')]))).toMatchObject({ value: 'b' });
    expect(await run(firstFound([answers(undefined)]))).toMatchObject({ value: undefined });
    expect(await run(firstFound([]))).toMatchObject({ kind: 'ok', value: undefined });
    const broken = op('broken')(async (): Promise<string | undefined> =>
      Promise.reject(new Error('a defect')),
    );
    expect((await run(firstFound([answers(undefined), broken]))).kind).toBe('defect');
  });
});
