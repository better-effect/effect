import { describe, expect, it } from '@rstest/core';
import { err, ok, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { cancellation } from '@better-effect/kernel/internal';
import type { JobFault, JobPassPorts, JobPlugin, PassPlan } from '@better-effect/zf-job-contract';
import { StateError, valueOp } from '@better-effect/zf-model';
import type { DirectorConfig } from '@better-effect/zf-model';
import { tickJobs } from '../src/jobs.ts';
import { jobNode, jobSlot, jobWorld, seamRig } from '../src/testkit/index.ts';

const MINUTE = 60_000;
const DONE: PassPlan = { kind: 'done', summary: 'closed 3' };

function rigOf(
  prepare: JobPlugin['prepare'],
  director: Partial<DirectorConfig> = {},
  over: {
    readonly name?: string;
    readonly between?: JobPlugin['between'];
    readonly before?: readonly JobPlugin[];
  } = {},
) {
  const { name: job = 'lead', between, before = [] } = over;
  const slot = jobSlot(job, 'mbp', {
    harness: 'code',
    model: 'none',
    vendor: 'code',
    terminal: null,
  });
  const node = jobNode(jobWorld(), slot);
  const rig = seamRig(node, {
    plugins: [
      ...before,
      { name: job, fallbackMinutes: 7, prepare, ...(between === undefined ? {} : { between }) },
    ],
    director,
  });
  const events = (name: string) =>
    node.log.events.filter(({ event }) => event === name).map(({ detail }) => detail);
  const told = () =>
    events('job-between-failed').map(
      (detail) => `${wordOf(detail?.['job'])} ${wordOf(detail?.['step'])}`,
    );
  const outcomes = () => events('pass-ended').map((detail) => detail?.['outcome']);
  return { node, rig, events, told, outcomes, tick: rig.tick };
}

const boom = (): never => {
  return panic(new Error('boom'));
};

function oddJob(between: NonNullable<JobPlugin['between']>): JobPlugin {
  return { name: 'odd', fallbackMinutes: 7, prepare: () => valueOp(DONE), between };
}

function quiet(seen: string[]): NonNullable<JobPlugin['between']> {
  return () => ({
    next: () => undefined,
    unheld: () => {
      seen.push('unheld');
    },
  });
}

function wordOf(text: unknown): string {
  return typeof text === 'string' ? text : '';
}

function firstWordOf(text: unknown): string {
  return typeof text === 'string' ? (text.split(' ')[0] ?? '') : '';
}

function comments(r: ReturnType<typeof rigOf>): readonly string[] {
  return r.node.world.tracker.calls
    .filter(({ method }) => method === 'postComment')
    .map(({ args }) => firstWordOf(args[1]));
}

describe('a pass of a job with no session', () => {
  it('[CJB-01] the pass ends with its summary, holds the lease, ends no session, posts no trace and has no usage (valid)', async () => {
    const r = rigOf(() => valueOp<PassPlan>(DONE));
    await r.tick();
    expect(r.events('pass-ended')).toMatchObject([
      { outcome: 'completed', cause: null, summary: 'closed 3', usage: null },
    ]);
    expect(comments(r)).toStrictEqual(['JOB']);
    expect(r.rig.sim.clears).toStrictEqual([]);
    expect(r.rig.sim.sends).toStrictEqual([]);
    expect(r.node.cell.get().slots[0]).toMatchObject({
      phase: 'free',
      runsDone: 1,
      session: { state: 'cleared' },
    });
    await r.node.world.clock.advance(7 * MINUTE);
    await r.tick();
    expect(r.events('pass-ended')).toHaveLength(2);
  });

  it('[CJB-02] three passes that are too long park the slot, and no key and no end of a session goes to a terminal (exceptional)', async () => {
    const slow = rigOf((ports) => async (_deps, ctx) => {
      await ports.clock.sleep(60 * MINUTE, { signal: ctx?.signal });
      return ok(DONE);
    });
    const { clock } = slow.node.world;
    const input = { memory: slow.rig.memory, retiring: new Set<string>() };
    for (let pass = 0; pass < 3; pass += 1) {
      const running = { done: false };
      const work = (async () => {
        await run(tickJobs(slow.rig.ports, input), {}, { clock });
        running.done = true;
      })();
      while (!running.done) await clock.advance(MINUTE);
      await work;
    }
    expect(slow.events('pass-ended').map((detail) => detail?.['cause'])).toStrictEqual([
      'pass-too-long',
      'pass-too-long',
      'pass-too-long',
    ]);
    expect(slow.events('slot-parked')).toHaveLength(1);
    expect(slow.rig.sim.clears).toStrictEqual([]);
    expect(slow.events('esc-failed')).toStrictEqual([]);
  });

  it('[CJB-03] a job gets only its own rights and its own options, and none with no config (valid, invalid)', async () => {
    const seen: unknown[] = [];
    const look = ({ setup }: JobPassPorts): Op<PassPlan, JobFault> => {
      seen.push([setup.may('say-it'), setup.may('other-word'), setup.options]);
      return valueOp<PassPlan>(DONE);
    };
    const jobRights = { lead: ['say-it'], check: ['other-word'] };
    await rigOf(look, {
      jobRights,
      jobOptions: { lead: { hours: 2 }, check: { hours: 9 } },
    }).tick();
    await rigOf(look, { jobRights: { check: ['say-it'] } }).tick();
    await rigOf(look).tick();
    await rigOf(look, { jobRights: {}, jobOptions: {} }, { name: 'constructor' }).tick();
    expect(seen).toStrictEqual([
      [true, false, { hours: 2 }],
      [false, false, undefined],
      [false, false, undefined],
      [false, false, undefined],
    ]);
  });

  it('[CJB-04] a job whose between throws does not stop the next job in the list, and each tick tells it once (exceptional)', async () => {
    const seen: string[] = [];
    const r = rigOf(() => valueOp(DONE), {}, { between: quiet(seen), before: [oddJob(boom)] });
    await r.tick();
    expect(r.told()).toStrictEqual(['odd between']);
    expect(seen).toStrictEqual(['unheld']);
    expect(r.outcomes()).toStrictEqual(['completed']);
    await r.node.world.clock.advance(MINUTE);
    await r.tick();
    expect(r.told()).toStrictEqual(['odd between', 'odd between']);
    expect(r.events('job-tick-failed')).toStrictEqual([]);
  });

  it('[CJB-05] a job whose unheld throws does not stop the next job in the list (exceptional)', async () => {
    const seen: string[] = [];
    const odd = oddJob(() => ({ next: () => undefined, unheld: boom }));
    const r = rigOf(() => valueOp(DONE), {}, { between: quiet(seen), before: [odd] });
    await r.tick();
    expect(r.told()).toStrictEqual(['odd unheld']);
    expect(seen).toStrictEqual(['unheld']);
    expect(r.outcomes()).toStrictEqual(['completed']);
  });

  it('[CJB-06] a job whose next throws still gets its pass, and the reason is one line of 200 characters (exceptional)', async () => {
    const long = (): never => {
      return panic(new Error(`bad\n${'x'.repeat(300)}`));
    };
    const r = rigOf(() => valueOp(DONE), {}, { between: () => ({ next: long, unheld: () => {} }) });
    await r.tick();
    expect(r.told()).toStrictEqual(['lead next']);
    expect(r.outcomes()).toStrictEqual(['completed']);
    const why = wordOf(r.events('job-between-failed')[0]?.['why']);
    expect([why.length, why.includes('\n')]).toStrictEqual([200, false]);
  });

  it('[CJB-07] a job with a slot whose own between throws still gets its pass, and both calls are told (exceptional)', async () => {
    const r = rigOf(() => valueOp(DONE), {}, { between: boom });
    await r.tick();
    expect(r.told()).toStrictEqual(['lead between', 'lead between']);
    expect(r.outcomes()).toStrictEqual(['completed']);
    expect(r.events('job-tick-failed')).toStrictEqual([]);
  });

  it('[CJB-08] a throw of the work of next is told with the slot, and the pass still runs in the same tick and in the next one (exceptional)', async () => {
    for (const work of [boom, () => async () => Promise.resolve(boom())]) {
      const r = rigOf(
        () => valueOp(DONE),
        {},
        {
          between: () => ({ next: () => work, unheld: () => {} }),
        },
      );
      const failed = () =>
        r.node.log.events.flatMap(({ event, slot, detail }) =>
          event === 'job-tick-failed' ? [[slot, wordOf(detail?.['why']).includes('boom')]] : [],
        );
      await r.tick();
      expect(failed()).toStrictEqual([['mbp-lead', true]]);
      expect(r.outcomes()).toStrictEqual(['completed']);
      await r.node.world.clock.advance(7 * MINUTE);
      await r.tick();
      expect(failed()).toStrictEqual([
        ['mbp-lead', true],
        ['mbp-lead', true],
      ]);
      expect(r.outcomes()).toStrictEqual(['completed', 'completed']);
      expect(r.told()).toStrictEqual([]);
    }
  });

  it('[CJB-09] [regression] a failure of the work of next ends the tick of the slot with its reason, and no pass runs in it (exceptional)', async () => {
    const lost = new StateError({ message: 'disk full', file: 'a.json', problems: [] });
    const work = () => async () => Promise.resolve(err(lost));
    const r = rigOf(
      () => valueOp(DONE),
      {},
      { between: () => ({ next: () => work, unheld: () => {} }) },
    );
    await r.tick();
    expect(r.events('job-tick-failed').map((detail) => detail?.['why'])).toStrictEqual([
      'disk full',
    ]);
    expect(r.outcomes()).toStrictEqual([]);
  });

  it('[CJB-10] [regression] a stop during the work of next stays a stop: no job-tick-failed and no pass (exceptional)', async () => {
    const seen: string[] = [];
    const between: NonNullable<JobPlugin['between']> = () => ({
      next: (ports) => () => async (_deps, ctx) => {
        seen.push('work');
        await ports.clock.sleep(5 * MINUTE, { signal: ctx?.signal });
        return ok(undefined);
      },
      unheld: () => {},
    });
    const r = rigOf(() => valueOp(DONE), {}, { between });
    const { clock } = r.node.world;
    const stop = cancellation();
    const input = { memory: r.rig.memory, retiring: new Set<string>() };
    const running = run(tickJobs(r.rig.ports, input), {}, { clock, signal: stop.signal });
    while (seen.length === 0) await clock.advance(0);
    stop.abort();
    await running;
    const events = r.node.log.events.map(({ event }) => event);
    expect(events).not.toContain('job-tick-failed');
    expect(events).not.toContain('pass-started');
  });
});
