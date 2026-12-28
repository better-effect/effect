import { describe, expect, it } from '@rstest/core';
import { ok, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { DEFAULT_GATE_TIMES, serialLock } from '@better-effect/zf-model';
import type { ExecError } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { FAKE_SHA } from '@better-effect/zf-testkit';
import type { ExecRule } from '@better-effect/zf-testkit';
import { APART_GATES, firstFound, lanePlanOf } from '../src/gate-lanes.ts';
import { gatesOf } from '../src/gate-parse.ts';
import { runOf } from '../src/gate-run.ts';
import { runGates } from '../src/gates.ts';
import type { GateDeps, GateResult } from '../src/gates.ts';
import { RUNNER, gate, gateNamesOf, setup, storedGatesOf, whyOf } from './support/gate-bench.ts';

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

describe('the lanes of the gates: unit tests generated from this BDD description: Given a list of lanes of gate names, When the runner plans and runs the gates of a stage, Then the gates that no lane names run first in the order of the stage and a lane keeps its own order (GLA-01), no list keeps the gates in one row (GLA-02), a gate that only reads runs beside a gate that writes the tree while two gates that write the tree never run together (GLA-03), the first gate that fails ends the round and stops the others (GLA-04), a gate that fails before the lanes starts no lane (GLA-05), and the first found value wins, no value gives none and a defect is not lost (GLA-06), every gate of both stages that is not apart holds the tree alone (GLA-07), a gate that is stopped leaves the tree before the round ends (GLA-08), and a pass of CI for a head that moved in the meantime is no pass and is not kept (GLA-09)', () => {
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

  it('[GLA-07] of all the gates of both stages only the gates that are apart run beside another gate, so a gate that writes the tree excludes every other one (valid)', async () => {
    const made = setup();
    const { exec, seen } = watched(made.deps.exec, () => false);
    const site = {
      d: { ...made.deps, exec, times: () => DEFAULT_GATE_TIMES },
      i: made.input,
      env: {},
      ownEnv: {},
      tree: serialLock(),
    };
    const names = [...new Set([...gatesOf('red'), ...gatesOf('green')])];
    await Promise.all(
      names.map(async (name) => run(runOf(site, name, ['pnpm', 'nx', name], { heavy: true }))),
    );
    expect(new Set(seen.flat())).toStrictEqual(new Set(names));
    const holders = seen.map((open) => open.filter((name) => !APART_GATES.includes(name)));
    expect(Math.max(...holders.map((open) => open.length))).toBe(1);
    expect(seen.some((open) => open.length > 1)).toBe(true);
  });

  it('[GLA-08] the round ends only after the stopped command has ended, and a gate that waits for the tree never starts (invalid, exceptional)', async () => {
    const made = setup({
      rules: [{ match: ['node', 'clean-room'], output: { stdout: 'clean-room: 2 shared lines' } }],
      input: { localGates: LOCAL },
    });
    const started: string[] = [];
    let writers = 0;
    const exec: Exec = (input) =>
      op<{ errors: ExecError }>('slow-writer')(async (ctx): Promise<ExecOutput> => {
        const name = input.gate ?? 'none';
        started.push(name);
        if (name === 'clean-room') {
          await turns();
          return ctx.use(made.deps.exec(input));
        }
        writers += 1;
        try {
          await ctx.sleep(60_000);
          return await ctx.use(made.deps.exec(input));
        } finally {
          await turns();
          writers -= 1;
        }
      });
    const lanes = [['clean-room'], ['vocabulary'], ['api-report']];
    const done = await run(runGates({ ...made.deps, exec, lanes }, made.input));
    expect(done).toMatchObject({ kind: 'ok', value: { kind: 'follow-up', gate: 'clean-room' } });
    expect(writers).toBe(0);
    expect(started.toSorted((one, two) => one.localeCompare(two))).toStrictEqual([
      'clean-room',
      'vocabulary',
    ]);
  });

  it('[GLA-09] a head that moves while CI runs a gate of a lane gives a head-moved follow-up, and the pass of the old head is not kept (exceptional)', async () => {
    const heads = { now: FAKE_SHA };
    const other = 'd'.repeat(40);
    const made = setup({
      runner: RUNNER,
      input: { localGates: LOCAL },
      tweak: (git) => ({
        ...git,
        head: () => op('head-now')(async () => Promise.resolve(heads.now)),
      }),
    });
    const deps: GateDeps = {
      ...made.deps,
      lanes: [['clean-room'], ['vocabulary']],
      remote: {
        executor: {
          run: (ask) =>
            op('ci-of-old-head')(async () => {
              if (ask.gate !== 'vocabulary') return Promise.resolve({ kind: 'not-asked' });
              await turns();
              heads.now = other;
              return { kind: 'ran', code: 0, log: '', runId: 41, source: 'started' };
            }),
          close: () => async () => Promise.resolve(ok(undefined)),
        },
        writeLog: () => async () => Promise.resolve(ok(undefined)),
      },
    };
    const done = await run(runGates(deps, made.input));
    const result: GateResult =
      done.kind === 'ok' ? done.value : { kind: 'failed', cause: done.kind };
    expect(result.kind).toBe('follow-up');
    expect(whyOf(result)).toContain('The worktree head moved while the gate ran');
    expect(await storedGatesOf(made)).not.toContain('vocabulary');
  });
});
