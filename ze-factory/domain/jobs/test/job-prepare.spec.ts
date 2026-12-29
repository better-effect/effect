import { map } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { err, ok, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { cancellation } from '@better-effect/kernel/internal';
import type { JobFault, JobPassPorts, JobPlugin, PassPlan } from '@better-effect/zf-job-contract';
import { GitError, StateError, TrackerError, isoOf, valueOp } from '@better-effect/zf-model';
import { GhRateLimitError, PickError } from '@better-effect/tools-pick';
import { tickJobs } from '../src/jobs.ts';
import { storeOf } from '../src/pass-ports.ts';
import { seamRig } from './support/seam-rig.ts';
import {
  JOB_CONFIG,
  inMinutes,
  jobNode,
  jobSlot,
  jobWorld,
  seedLease,
  value,
} from '../src/testkit/index.ts';
import { fakeFiles, fakeLog } from '@better-effect/zf-testkit';

const MINUTE = 60_000;
const NEXT_LOG = 901;
const fault =
  (error: JobFault): Op<PassPlan, JobFault> =>
  async () =>
    Promise.resolve(err(error));

function rigOf(
  prepare: JobPlugin['prepare'],
  over: Partial<JobPlugin> = { model: { phrase: 'lead the way' } },
) {
  const node = jobNode(jobWorld(), jobSlot('lead'));
  const plugin: JobPlugin = { name: 'lead', fallbackMinutes: 7, prepare, ...over };
  const rig = seamRig(node, { plugins: [plugin] });
  return {
    node,
    rig,
    tick: rig.tick,
    ended: () =>
      node.log.events
        .filter(({ event }) => event === 'pass-ended')
        .map(({ detail }) => [detail?.['outcome'], detail?.['cause'], detail?.['summary']]),
  };
}

describe('the runtime asks a job for its pass', () => {
  it('[JPP-01] done ends the pass with its summary, writes its files and starts no session (valid)', async () => {
    const r = rigOf(() =>
      valueOp<PassPlan>({
        kind: 'done',
        summary: 'closed 3',
        files: [{ name: 'a.json', value: { n: 1 } }],
      }),
    );
    await r.tick();
    expect(r.rig.sim.sends).toHaveLength(0);
    expect(r.ended()).toStrictEqual([['completed', null, 'closed 3']]);
    const files = r.node.files.runFiles();
    expect(
      Object.entries(files)
        .filter(([name]) => name.endsWith('/inputs/a.json'))
        .map(([, text]) => text),
    ).toStrictEqual(['{\n  "n": 1\n}']);
    expect(Object.keys(files).some((name) => name.endsWith('job-order.md'))).toBe(false);
  });
  it('[JPP-15] a job with no model does not need the base, reads its own slot, agent and interval, and its summary is cut to one line of 500 characters (valid)', async () => {
    const seen: unknown[] = [];
    const r = rigOf(({ setup: { job, slot, agentId, everyMinutes } }) => {
      seen.push({ job, slot, agentId, everyMinutes });
      return valueOp<PassPlan>({ kind: 'done', summary: `one\n${'x'.repeat(600)}` });
    }, {});
    r.rig.sim.baseFails = true;
    await r.tick();
    expect(seen).toStrictEqual([
      { job: 'lead', slot: 'mbp-lead', agentId: 'octo/mbp/mbp-lead', everyMinutes: 7 },
    ]);
    expect(r.ended()).toStrictEqual([['completed', null, `one ${'x'.repeat(496)}`]]);
  });
  it('[JPP-02] ask-model puts each input in the order and sends it (valid)', async () => {
    const r = rigOf(() =>
      valueOp<PassPlan>({
        kind: 'ask-model',
        inputs: [
          { kind: 'file', name: 'hits.json', value: [1], about: 'the hits.' },
          { kind: 'note', text: 'Take care.' },
        ],
      }),
    );
    await r.tick();
    expect(r.rig.sim.sends).toHaveLength(1);
    const order =
      Object.entries(r.node.files.runFiles()).find(([name]) =>
        name.endsWith('job-order.md'),
      )?.[1] ?? '';
    expect(order).toContain('/inputs/hits.json: the hits.\n- Take care.\n');
    const hits = Object.entries(r.node.files.runFiles()).filter(([name]) =>
      name.endsWith('/inputs/hits.json'),
    );
    expect(hits.map(([, text]) => text)).toStrictEqual(['[\n  1\n]']);
  });
  it('[JPP-03] each fault ends the pass with its cause, and only a transition that is not valid counts to the park (exceptional)', async () => {
    const faults: readonly (readonly [JobFault, string, number?])[] = [
      [new TrackerError({ message: 'x', class: 'outage', status: 502, write: false }), 'outage'],
      [
        new TrackerError({ message: 'x', class: 'invalid-transition', status: 422, write: true }),
        'invalid-transition',
        1,
      ],
      [new GhRateLimitError({ message: 'x', transient: true }), 'rate-limited'],
      [new PickError({ message: 'x' }), 'read-failed'],
      [new GitError({ message: 'x', args: [], stderr: '' }), 'read-failed'],
      [new StateError({ message: 'x', file: 'x', problems: [] }), 'state-failed'],
    ];
    for (const [error, cause, counted = 0] of faults) {
      const r = rigOf(() => fault(error));
      await r.tick();
      expect(r.ended()).toStrictEqual([['failed', cause, cause]]);
      const told = r.node.log.events.filter(({ event }) => event === 'job-prepare-failed');
      expect(told.map(({ detail }) => detail)).toStrictEqual([{ job: 'lead', cause, why: 'x' }]);
      expect(r.node.cell.get().slots[0]?.failedInRow).toBe(counted);
    }
  });
  it('[JPP-04] a throw, an ask with no model, a bad file name, a name twice and a value that is no JSON are code-fault (invalid)', async () => {
    const circle: { self?: object } = {};
    circle.self = circle;
    const bad: readonly (readonly [JobPlugin['prepare'], Partial<JobPlugin>])[] = [
      [
        () =>
          valueOp<PassPlan>({
            kind: 'done',
            summary: 's',
            files: [{ name: 'a.json', value: circle }],
          }),
        {},
      ],
      [
        () => {
          return panic(new Error('boom'));
        },
        {},
      ],
      [
        () => async () => {
          await Promise.resolve();
          return panic(new Error('boom'));
        },
        {},
      ],
      [() => valueOp<PassPlan>({ kind: 'ask-model', inputs: [] }), {}],
      [
        () =>
          valueOp<PassPlan>({
            kind: 'done',
            summary: 's',
            files: [{ name: 'a.json', value: { toJSON: () => undefined } }],
          }),
        {},
      ],
      [
        () =>
          valueOp<PassPlan>({
            kind: 'done',
            summary: 's',
            files: [{ name: '../x.json', value: {} }],
          }),
        {},
      ],
      [
        () =>
          valueOp<PassPlan>({
            kind: 'ask-model',
            inputs: [{ kind: 'file', name: '../x.json', value: {}, about: 'x' }],
          }),
        { model: { phrase: 'lead the way' } },
      ],
      [
        () =>
          valueOp<PassPlan>({
            kind: 'done',
            summary: 's',
            files: [{ name: 'team-state.json', value: {} }],
          }),
        {},
      ],
      [
        () =>
          valueOp<PassPlan>({
            kind: 'done',
            summary: 's',
            files: [
              { name: 'a.json', value: {} },
              { name: 'a.json', value: {} },
            ],
          }),
        {},
      ],
    ];
    for (const [prepare, over] of bad) {
      const r = rigOf(prepare, over);
      await r.tick();
      expect(r.ended()).toStrictEqual([['failed', 'code-fault', 'code-fault']]);
      const written = Object.keys(r.node.files.runFiles());
      expect(written.filter((name) => name.includes('/inputs/'))).toStrictEqual([]);
    }
  });
  it('[JPP-13] a stop during prepare logs no fault and leaves the run, and the next start ends it as resume (exceptional)', async () => {
    const r = rigOf((ports) => async (_deps, ctx) => {
      await ports.clock.sleep(5 * MINUTE, { signal: ctx?.signal });
      return ok({ kind: 'done', summary: 'never' });
    });
    const { clock } = r.node.world;
    const stop = cancellation();
    const input = { memory: r.rig.memory, retiring: new Set<string>() };
    const running = run(tickJobs(r.rig.ports, input), {}, { clock, signal: stop.signal });
    while (r.node.cell.get().slots[0]?.phase !== 'ordered') await clock.advance(0);
    stop.abort();
    await running;
    const events = r.node.log.events.map(({ event }) => event);
    expect(events).not.toContain('job-prepare-failed');
    expect(r.ended()).toStrictEqual([]);
    await r.tick();
    expect(r.ended()).toStrictEqual([['failed', 'resume', 'resume']]);
  });
  it('[JPP-14] a failed write of an input file ends the pass as state-failed and sends nothing (exceptional)', async () => {
    const r = rigOf(() =>
      valueOp<PassPlan>({ kind: 'done', summary: 's', files: [{ name: 'a.json', value: {} }] }),
    );
    const error = new StateError({ message: 'disk full', file: 'a.json', problems: [] });
    const { runs } = r.node.files;
    const write: typeof runs.write = (dir, name, text) =>
      name === 'inputs/a.json'
        ? async () => Promise.resolve(err(error))
        : runs.write(dir, name, text);
    const files = { ...r.node.files, runs: { ...runs, write } };
    const input = { memory: r.rig.memory, retiring: new Set<string>() };
    await value(tickJobs({ ...r.rig.ports, files }, input));
    expect(r.ended()).toStrictEqual([['failed', 'state-failed', 'state-failed']]);
  });
  it('[JPP-05] a pass that a restart cut before its order fails as resume (exceptional)', async () => {
    const r = rigOf(() => valueOp<PassPlan>({ kind: 'ask-model', inputs: [] }));
    await r.tick();
    const runDir = r.node.cell.get().slots[0]?.run?.runDir ?? '';
    await value(r.node.files.runs.remove(runDir));
    await value(
      r.node.cell.update((s) => ({
        ...s,
        slots: s.slots.map((slot) => ({ ...slot, phase: 'ordered' as const })),
      })),
    );
    await r.tick();
    expect(r.ended()).toStrictEqual([['failed', 'resume', 'resume']]);
  });
  it('[JPP-06] the store keeps one JSON file, gives undefined with no file, and logs a file that is no JSON (valid, empty, invalid)', async () => {
    const seen: unknown[] = [];
    const prepare =
      (ports: JobPassPorts): Op<PassPlan, JobFault> =>
      async (deps) => {
        const read = await ports.store.read()(deps);
        seen.push(read.kind === 'ok' ? read.value : 'failed');
        await ports.store.write({ version: 1 })(deps);
        return ok({ kind: 'done', summary: 's' });
      };
    const r = rigOf(prepare);
    await r.tick();
    await r.node.world.clock.advance(8 * 60_000);
    await r.tick();
    const file =
      Object.keys(r.node.files.runFiles()).find((name) => name.endsWith('job-memory/lead.json')) ??
      '';
    await value(r.node.files.runs.write(file.replace('/lead.json', ''), 'lead.json', 'no json'));
    await r.node.world.clock.advance(8 * 60_000);
    await r.tick();
    expect(seen).toStrictEqual([undefined, { version: 1 }, undefined]);
    expect(r.node.log.events.filter(({ event }) => event === 'job-store-unreadable')).toHaveLength(
      1,
    );
  });

  it('[JPP-07] mayGoOn is true for 10 minutes, and a prepare that does not end and listens to its signal is cut after 15 minutes with the cause pass-too-long, which counts (exceptional)', async () => {
    const asked: boolean[] = [];
    const r = rigOf((ports, pass) => async (_deps, ctx) => {
      for (const minutes of [0, 9, 2]) {
        await ports.clock.sleep(minutes * MINUTE, { signal: ctx?.signal });
        asked.push(pass.mayGoOn());
      }
      await ports.clock.sleep(60 * MINUTE, { signal: ctx?.signal });
      return ok({ kind: 'done', summary: 'never' });
    });
    const { clock } = r.node.world;
    const input = { memory: r.rig.memory, retiring: new Set<string>() };
    const running = run(tickJobs(r.rig.ports, input), {}, { clock });
    while (asked.length === 0) await clock.advance(0);
    for (let minute = 0; minute < 16; minute += 1) await clock.advance(MINUTE);
    const done = await running;
    expect(done.kind).toBe('ok');
    expect(asked).toStrictEqual([true, true, false]);
    expect(r.ended()).toStrictEqual([['failed', 'pass-too-long', 'pass-too-long']]);
    expect(r.node.cell.get().slots[0]?.failedInRow).toBe(1);
  });

  it('[JPP-08] the work between two passes runs only under a fresh lease, its memory lives as long as the runner, and a job of a machine with no lease is told each tick (valid, exceptional)', async () => {
    const seen: string[] = [];
    let made = 0;
    const between: JobPlugin['between'] = () => {
      made += 1;
      let due = true;
      return {
        next: () => {
          if (!due) return undefined;
          due = false;
          return () => async () => {
            seen.push('work');
            return Promise.resolve(ok(undefined));
          };
        },
        unheld: ({ setup }) => {
          seen.push(`unheld ${setup.job}`);
        },
      };
    };
    const r = rigOf(() => valueOp<PassPlan>({ kind: 'done', summary: 's' }), { between });
    await r.tick();
    await r.tick();
    expect(seen).toStrictEqual(['unheld lead', 'work']);
    expect(made).toBe(1);
  });

  it('[JPP-09] the same value is not written again, another value is, and a failed read is a state error (valid, exceptional)', async () => {
    const { runs, readText } = fakeFiles();
    const log = fakeLog();
    const writes: string[] = [];
    const write: typeof runs.write = (dir, name, text) => {
      writes.push(`${dir}/${name}`);
      return runs.write(dir, name, text);
    };
    const files = { readText, runs: { ...runs, write } };
    const store = storeOf({ files, log, config: JOB_CONFIG }, 'lead');
    for (const read of [1, 1, 2]) await value(store.write({ version: 1, read }));
    const file = `${JOB_CONFIG.home}/job-memory/lead.json`;
    expect(writes).toStrictEqual([file, file]);
    expect(await value(store.read())).toStrictEqual({ version: 1, read: 2 });
    const error = new StateError({ message: 'no read', file, problems: [] });
    const broken = {
      readText,
      runs: { ...runs, read: () => async () => Promise.resolve(err(error)) },
    };
    const ended = await run(storeOf({ files: broken, log, config: JOB_CONFIG }, 'lead').read());
    expect(ended).toStrictEqual(err(error));
    const noText = { toJSON: () => undefined };
    expect(await run(store.write(noText))).toHaveProperty('kind', 'defect');
    expect(
      await run(storeOf({ files, log, config: JOB_CONFIG }, 'sweep').write(noText)),
    ).toHaveProperty('kind', 'defect');
    expect(writes).toStrictEqual([file, file]);
    const r = rigOf((ports) => async (deps) => {
      await ports.store.write(noText)(deps);
      return ok({ kind: 'done', summary: 's' });
    });
    await r.tick();
    expect(r.ended()).toStrictEqual([['failed', 'code-fault', 'code-fault']]);
    const names = Object.keys(r.node.files.runFiles());
    expect(names.filter((name) => name.includes('job-memory/'))).toStrictEqual([]);
  });

  it('[JPP-10] a slot of a job that the list does not hold fails its pass as code-fault and sends nothing (invalid)', async () => {
    const node = jobNode(jobWorld(), jobSlot('gone'));
    const rig = seamRig(node, { plugins: [] });
    await rig.tick();
    expect(rig.sim.sends).toHaveLength(0);
    const ended = node.log.events.filter(({ event }) => event === 'pass-ended');
    expect(ended.map(({ detail }) => detail?.['cause'])).toStrictEqual(['code-fault']);
  });

  it('[JPP-11] a pass that a restart cut between its order and the send sends the same order and asks the job no second time (exceptional)', async () => {
    let asked = 0;
    const r = rigOf(() => {
      asked += 1;
      return valueOp<PassPlan>({ kind: 'ask-model', inputs: [] });
    });
    await r.tick();
    await value(
      r.node.cell.update((s) => ({
        ...s,
        slots: s.slots.map((slot) => ({ ...slot, phase: 'ordered' as const })),
      })),
    );
    await r.tick();
    expect(r.rig.sim.sends).toHaveLength(2);
    expect(asked).toBe(1);
    expect(r.ended()).toStrictEqual([]);
  });

  it('[JPP-12] work between two passes does not run when its beat finds another holder, or cannot be read (exceptional)', async () => {
    for (const fails of [false, true]) {
      const seen: string[] = [];
      let due = false;
      const between: JobPlugin['between'] = () => ({
        next: () =>
          due
            ? () => async () => {
                seen.push('work');
                return Promise.resolve(ok(undefined));
              }
            : undefined,
        unheld: () => {},
      });
      const r = rigOf(() => valueOp<PassPlan>({ kind: 'done', summary: 's' }), { between });
      await r.tick();
      due = true;
      const { world } = r.node;
      await world.clock.advance(MINUTE);
      if (fails) world.tracker.failNext('comments', 'outage');
      else
        seedLease(world, {
          id: 5000,
          job: 'lead',
          holder: 'octo/lap/lap-lead',
          leaseUntil: inMinutes(30, world.clock.now()),
          createdAt: isoOf(world.clock.now()),
        });
      await r.tick();
      expect(seen).toStrictEqual([]);
    }
  });

  it('[JPP-16] a due pass whose beat moves the lease to a new sweep log starts no second pass while the partner of its pair holds a lease there on the same vendor, and starts it on another vendor (valid, invalid)', async () => {
    const asked = { claude: 0, codex: 0 };
    for (const vendor of ['claude', 'codex'] as const) {
      const r = rigOf(
        () => {
          asked[vendor] += 1;
          return valueOp<PassPlan>({ kind: 'done', summary: 's' });
        },
        { fallbackMinutes: 3, otherVendorThan: 'check' },
      );
      await r.tick();
      const { world } = r.node;
      world.openLog = { number: NEXT_LOG };
      await world.clock.advance(3 * MINUTE);
      const now = world.clock.now();
      const partner = { job: 'check', holder: 'octo/lap/lap-check', vendor };
      const lease = { id: 700, leaseUntil: inMinutes(30, now), createdAt: isoOf(now) };
      seedLease(world, { ...partner, ...lease }, NEXT_LOG);
      await r.tick();
    }
    expect(asked).toStrictEqual({ claude: 1, codex: 2 });
  });

  it('[JPP-17] a job named constructor and a job named worker-1 read their own interval, store and work between two passes (valid)', async () => {
    for (const name of ['constructor', 'worker-1']) {
      const seen: unknown[] = [];
      const node = jobNode(jobWorld(), jobSlot(name));
      const plugin: JobPlugin = {
        name,
        fallbackMinutes: 7,
        prepare: ({ setup, store }) => {
          seen.push([setup.job, setup.everyMinutes]);
          return map(store.write({ count: 1 }), (): PassPlan => ({ kind: 'done', summary: 's' }));
        },
        between: () => ({
          next: () => {
            seen.push('next');
            return undefined;
          },
          unheld: () => {},
        }),
      };
      await seamRig(node, { plugins: [plugin] }).tick();
      expect(seen).toStrictEqual(['next', [name, 7]]);
      const names = Object.keys(node.files.runFiles());
      expect(names.filter((file) => file.endsWith(`/job-memory/${name}.json`))).toHaveLength(1);
      expect(node.cell.get().slots[0]?.run?.entry).toBe('');
    }
  });
});
