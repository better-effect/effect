import { ok } from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_CLOCK, fakeClock, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { scope } from '@better-effect/core';
import { ExecError, attempt } from '@better-effect/zf-model';
import type { Exec, ExecInput } from '@better-effect/zf-ports';
import { fakeExec, fakeLog } from '@better-effect/zf-testkit';
import { memoryLanes } from '../src/memory-lanes.ts';
import { heavyQueue } from '../src/queue.ts';
import type { HeavyQueue, Queued } from '../src/queue.ts';
import type { HeavyRequest } from '../src/queue-state.ts';
import { DROPPED_TEXT, heavyOf, labelOf, queuedExec } from '../src/queued-exec.ts';
import type { QueuedOwner } from '../src/queued-exec.ts';

function input(
  command: string,
  args: readonly string[] = [],
  more: Partial<ExecInput> = {},
): ExecInput {
  return { command, args, timeout: 1000, ...more };
}

function rig(width = 1) {
  const log = fakeLog();
  const queue = heavyQueue(
    {
      clock: DEFAULT_CLOCK,
      log,
      lanes: memoryLanes(width),
      shortLanes: memoryLanes(width),
      pid: 1,
      home: '/h',
    },
    { width, shortWidth: width, slowWaitMs: 60_000, pollMs: 1 },
  );
  const exec = fakeExec([
    { match: ['pnpm'], output: { stdout: 'done' } },
    { match: ['git'] },
    { match: ['node'] },
  ]);
  const owner = (patch: Partial<QueuedOwner> = {}): QueuedOwner => ({
    kind: 'gate',
    slot: 'one',
    issue: 7,
    cancelled: () => false,
    ...patch,
  });
  return { log, queue, exec, owner };
}

describe('queued exec: unit tests generated from this BDD description: Given an exec that goes through the heavy queue, When commands run, Then a command with the heavy flag waits for its turn whatever its program is, a command with the flag false never waits, and a command without the flag waits only when it is a pnpm command or an rstest rerun, a heavy command is labelled by its log file or its first four words, a command that the queue drops fails with the heavy queue error, and the owner and the input can both cancel a waiting command', () => {
  it('[HVQ-12] a pnpm command and an rstest rerun are heavy, and git, sh and other node programs are not (valid, invalid)', () => {
    expect(heavyOf(input('pnpm', ['preflight']))).toBe(true);
    expect(heavyOf(input('/usr/local/bin/pnpm', ['nx']))).toBe(true);
    expect(heavyOf(input('node', ['/w/node_modules/@rstest/core/bin/rstest.js', 'run']))).toBe(
      true,
    );
    expect(heavyOf(input('git', ['status']))).toBe(false);
    expect(heavyOf(input('sh', ['-c', 'pnpm preflight']))).toBe(false);
    expect(heavyOf(input('node', ['ze-factory/apps/cli/src/otel-report-main.ts']))).toBe(false);
    expect(heavyOf(input('node'))).toBe(false);
  });

  it('[HVQ-19] a command with the heavy flag is decided by the flag alone: true waits for any program, false never waits, and an unset flag keeps the program rule (valid, invalid)', () => {
    expect(heavyOf(input('node', ['clean-room'], { heavy: true }))).toBe(true);
    expect(heavyOf(input('git', ['status'], { heavy: true }))).toBe(true);
    expect(heavyOf(input('pnpm', ['preflight'], { heavy: false }))).toBe(false);
    expect(
      heavyOf(input('node', ['/w/node_modules/@rstest/core/bin/rstest.js'], { heavy: false })),
    ).toBe(false);
    expect(heavyOf(input('pnpm', ['preflight']))).toBe(true);
    expect(heavyOf(input('node', ['clean-room']))).toBe(false);
  });

  it('[HVQ-20] a node command with the heavy flag goes through the queue and a pnpm command with the flag false does not (valid)', async () => {
    const { log, queue, exec, owner } = rig();
    const wrapped = queuedExec(queue, owner(), exec);
    expect((await run(wrapped(input('node', ['clean-room'], { heavy: true })))).kind).toBe('ok');
    expect(log.events.map((event) => event.event)).toStrictEqual([
      'heavy-queued',
      'heavy-started',
      'heavy-ended',
    ]);
    expect((await run(wrapped(input('pnpm', ['--version'], { heavy: false })))).kind).toBe('ok');
    expect(log.events).toHaveLength(3);
    expect(exec.calls.map((call) => call.command)).toStrictEqual(['node', 'pnpm']);
  });

  it('[HVQ-13] the label is the base name of the log file, or the first four words of the command (valid)', () => {
    expect(labelOf(input('pnpm', ['preflight'], { logFile: '/run/logs/prepare-2.log' }))).toBe(
      'prepare-2.log',
    );
    expect(labelOf(input('pnpm', ['nx', 'run-many', '-t', 'build', '-p', 'lint']))).toBe(
      'pnpm nx run-many -t',
    );
    expect(labelOf(input('pnpm', ['install'], { logFile: '' }))).toBe('pnpm install');
  });

  it('[HVQ-14] a heavy command runs through the queue, logs its events with the owner and returns the output (valid)', async () => {
    const { log, queue, exec, owner } = rig();
    const wrapped = queuedExec(queue, owner(), exec);
    const result = await run(
      wrapped(input('pnpm', ['preflight'], { logFile: '/run/logs/gate-1.log' })),
    );
    expect(result).toStrictEqual({ kind: 'ok', value: { code: 0, stdout: 'done', stderr: '' } });
    expect(
      log.events.map((event) => [event.slot, event.event, event.detail?.['label']]),
    ).toStrictEqual([
      ['one', 'heavy-queued', 'gate-1.log'],
      ['one', 'heavy-started', 'gate-1.log'],
      ['one', 'heavy-ended', 'gate-1.log'],
    ]);
    const [queued] = log.events;
    expect(queued?.detail).toStrictEqual({
      job: log.events[2]?.detail?.['job'],
      group: 'short',
      kind: 'gate',
      label: 'gate-1.log',
      issue: 7,
      ahead: 0,
    });
  });

  it('[HVQ-15] a command that is not heavy runs at once and never touches the queue (valid)', async () => {
    const { log, queue, exec, owner } = rig();
    const wrapped = queuedExec(queue, owner(), exec);
    expect((await run(wrapped(input('git', ['status'])))).kind).toBe('ok');
    expect(log.events).toStrictEqual([]);
    expect(exec.calls.map((call) => call.command)).toStrictEqual(['git']);
  });

  it('[HVQ-16] a command whose owner is cancelled is dropped with the heavy queue error and never runs (invalid)', async () => {
    const { log, queue, exec, owner } = rig();
    const wrapped = queuedExec(queue, owner({ cancelled: () => true }), exec);
    const result = await run(wrapped(input('pnpm', ['preflight'])));
    expect(result).toStrictEqual({
      kind: 'failure',
      error: new ExecError({
        message: DROPPED_TEXT,
        command: ['pnpm', 'preflight'],
        reason: 'failed',
      }),
    });
    expect(DROPPED_TEXT).toBe('heavy-queue: dropped (stop)');
    expect(exec.calls).toStrictEqual([]);
    expect(log.events.map((event) => event.event)).toStrictEqual(['heavy-queued', 'heavy-dropped']);
  });

  it('[HVQ-17] a command whose abort flag is set is dropped as well, and a command that is not aborted runs (invalid, valid)', async () => {
    const { queue, exec, owner } = rig();
    const wrapped = queuedExec(queue, owner(), exec);
    const aborted = await run(wrapped(input('pnpm', ['nx'], { abort: { aborted: true } })));
    expect(aborted.kind).toBe('failure');
    expect(exec.calls).toStrictEqual([]);
    const free = await run(wrapped(input('pnpm', ['nx'], { abort: { aborted: false } })));
    expect(free.kind).toBe('ok');
    expect(exec.calls).toHaveLength(1);
  });

  it('[HVQ-18] an exec failure of a heavy command comes back unchanged and frees the lane for the next command (exceptional)', async () => {
    const { queue, owner } = rig();
    const failing = fakeExec([{ match: ['pnpm'], error: 'timeout' }]);
    const wrapped = queuedExec(queue, owner(), failing);
    const first = await run(wrapped(input('pnpm', ['preflight'])));
    expect(first.kind === 'failure' ? first.error.reason : first.kind).toBe('timeout');
    const second = await run(wrapped(input('pnpm', ['preflight'])));
    expect(second.kind === 'failure' ? second.error.reason : second.kind).toBe('timeout');
    expect(failing.calls).toHaveLength(2);
  });
});

describe('memory lanes: unit tests generated from this BDD description: Given in-memory lanes of a width, When lanes are taken and released, Then each take gets the lowest free lane, a full set gives nothing, a release frees only its own lane and a second release changes nothing', () => {
  const holder = {
    pid: 1,
    home: '/h',
    kind: 'gate',
    slot: 'one',
    issue: 7,
    label: 'x',
    since: 0,
  } as const;

  it('[HVQ-19] lanes are taken in order, a full set gives nothing, and a release frees that lane for the next take (valid, invalid)', async () => {
    const lanes = memoryLanes(2);
    const take = async () => {
      const result = await run(lanes.take(holder));
      return result.kind === 'ok' ? result.value : undefined;
    };
    const first = await take();
    const second = await take();
    expect([first?.lane, second?.lane]).toStrictEqual([0, 1]);
    expect(await take()).toBeUndefined();
    if (first !== undefined) {
      await run(first.release());
      await run(first.release());
    }
    expect((await take())?.lane).toBe(0);
    expect(await take()).toBeUndefined();
  });

  function slowRig() {
    const clock = fakeClock();
    const queue = heavyQueue(
      {
        clock,
        log: fakeLog(),
        lanes: memoryLanes(1),
        shortLanes: memoryLanes(1),
        pid: 1,
        home: '/h',
      },
      { width: 1, slowWaitMs: 60_000, pollMs: 1 },
    );
    const exec: Exec = () =>
      op<{ errors: ExecError }>('slow-exec')(async () => {
        await clock.sleep(2000);
        return { code: 0, stdout: 'done', stderr: '' };
      });
    const waits: number[] = [];
    const noteWait = (waitMs: number): Op<void> =>
      op('note-wait')(async () => {
        waits.push(waitMs);
        return Promise.resolve();
      });
    return { clock, queue, exec, waits, noteWait };
  }

  it('[HVQ-27] a heavy command that waited behind another reports its wait to the owner once, after it ran (valid)', async () => {
    const { clock, queue, exec, waits, noteWait } = slowRig();
    const owner: QueuedOwner = {
      kind: 'gate',
      slot: 'one',
      issue: 7,
      cancelled: () => false,
      noteWait,
    };
    const wrapped = queuedExec(queue, owner, exec);
    const first = run(wrapped(input('pnpm', ['a'])));
    await clock.advance(0);
    const second = run(wrapped(input('pnpm', ['b'])));
    await clock.advance(0);
    await clock.advance(2000);
    await clock.advance(1);
    await clock.advance(2000);
    expect((await first).kind).toBe('ok');
    expect((await second).kind).toBe('ok');
    expect(waits).toStrictEqual([0, 2001]);
  });

  it('[HVQ-151] an owner whose jobs run beside each other gets the wait and the run time of each, and an owner with no flag runs them one by one (valid, invalid)', async () => {
    for (const [beside, second] of [
      [true, 0],
      [false, 2001],
    ] as const) {
      const clock = fakeClock();
      const queue = heavyQueue(
        {
          clock,
          log: fakeLog(),
          lanes: memoryLanes(1),
          shortLanes: memoryLanes(2),
          pid: 1,
          home: '/h',
        },
        { width: 1, shortWidth: 2, slowWaitMs: 600_000, pollMs: 1 },
      );
      const noted: (readonly [number, number])[] = [];
      const owner: QueuedOwner = {
        kind: 'request',
        slot: 'one',
        issue: 7,
        cancelled: () => false,
        beside,
        noteWait: (waitMs, runMs) =>
          op('note-both')(async () => {
            noted.push([waitMs, runMs]);
            return Promise.resolve();
          }),
      };
      const wrapped = queuedExec(queue, owner, () =>
        op('slow')(async () => {
          await clock.sleep(2000);
          return { code: 0, stdout: '', stderr: '' };
        }),
      );
      const jobs = [run(wrapped(input('pnpm', ['a']))), run(wrapped(input('pnpm', ['b'])))];
      for (const ms of [0, 0, 2000, 1, 0, 2000]) await clock.advance(ms);
      await Promise.all(jobs);
      expect(noted).toStrictEqual([
        [0, 2000],
        [second, 2000],
      ]);
    }
  });

  it('[HVQ-28] a command that is not heavy and a command that is dropped report no wait, and an owner with no noteWait runs as before (invalid)', async () => {
    const { clock, queue, exec, waits, noteWait } = slowRig();
    const owner: QueuedOwner = {
      kind: 'gate',
      slot: 'one',
      issue: 7,
      cancelled: () => true,
      noteWait,
    };
    const dropped = await run(queuedExec(queue, owner, exec)(input('pnpm', ['a'])));
    expect(dropped.kind).toBe('failure');
    const light = run(queuedExec(queue, owner, exec)(input('git', ['status'])));
    await clock.advance(2000);
    expect((await light).kind).toBe('ok');
    expect(waits).toStrictEqual([]);
    const plain = run(
      queuedExec(
        queue,
        { kind: 'gate', slot: 'one', issue: 7, cancelled: () => false },
        exec,
      )(input('pnpm', ['b'])),
    );
    await clock.advance(0);
    await clock.advance(2000);
    expect((await plain).kind).toBe('ok');
  });

  it('[HVQ-29] a noteWait that fails does not fail the command or change its output (exceptional)', async () => {
    const { clock, queue, exec } = slowRig();
    const owner: QueuedOwner = {
      kind: 'gate',
      slot: 'one',
      issue: 7,
      cancelled: () => false,
      noteWait: () => op('note-fails')(async () => Promise.reject(new Error('state not written'))),
    };
    const done = run(queuedExec(queue, owner, exec)(input('pnpm', ['a'])));
    await clock.advance(0);
    await clock.advance(2000);
    expect(await done).toStrictEqual({
      kind: 'ok',
      value: { code: 0, stdout: 'done', stderr: '' },
    });
  });
  it('[HVQ-42] a command with the gate name preflight goes to the long group and a command with another gate name or none goes to the short group, so a prepare command runs beside a preflight and reports a wait of 0 (valid)', async () => {
    const clock = fakeClock();
    const log = fakeLog();
    const queue = heavyQueue(
      {
        clock,
        log,
        lanes: memoryLanes(1),
        shortLanes: memoryLanes(1),
        pid: 1,
        home: '/h',
      },
      { width: 1, slowWaitMs: 60_000, pollMs: 1 },
    );
    const exec: Exec = () =>
      op<{ errors: ExecError }>('slow-exec')(async () => {
        await clock.sleep(2000);
        return { code: 0, stdout: 'done', stderr: '' };
      });
    const waits: number[] = [];
    const noteWait = (waitMs: number): Op<void> =>
      op('note')(async () => {
        waits.push(waitMs);
        return Promise.resolve();
      });
    const ownerOf = (kind: 'gate' | 'prepare', slot: string): QueuedOwner => ({
      kind,
      slot,
      issue: 7,
      cancelled: () => false,
      noteWait,
    });
    const preflight = run(
      queuedExec(
        queue,
        ownerOf('gate', 'one'),
        exec,
      )(input('pnpm', ['preflight'], { gate: 'preflight' })),
    );
    await clock.advance(0);
    const prepare = run(
      queuedExec(queue, ownerOf('prepare', 'two'), exec)(input('pnpm', ['install'])),
    );
    const vocabulary = run(
      queuedExec(
        queue,
        ownerOf('gate', 'three'),
        exec,
      )(input('pnpm', ['vocabulary'], { gate: 'vocabulary' })),
    );
    await clock.advance(0);
    const eventsOf = (slot: string): readonly string[] =>
      log.events.filter((event) => event.slot === slot).map((event) => event.event);
    expect(eventsOf('one')).toStrictEqual(['heavy-queued', 'heavy-started']);
    expect(eventsOf('two')).toStrictEqual(['heavy-queued', 'heavy-started']);
    expect(eventsOf('three')).toStrictEqual(['heavy-queued']);
    await clock.advance(2000);
    await clock.advance(1);
    await clock.advance(2000);
    expect((await preflight).kind).toBe('ok');
    expect((await prepare).kind).toBe('ok');
    expect((await vocabulary).kind).toBe('ok');
    expect(waits).toStrictEqual([0, 0, 2001]);
  });
  it('[HVQ-50] a command with the flag follows starts before a plain command that waited first, and a command without the flag keeps its place (valid, invalid)', async () => {
    const clock = fakeClock();
    const log = fakeLog();
    const queue = heavyQueue(
      { clock, log, lanes: memoryLanes(1), shortLanes: memoryLanes(1), pid: 1, home: '/h' },
      { width: 1, slowWaitMs: 60_000, pollMs: 1 },
    );
    const started: string[] = [];
    const execOf =
      (name: string): Exec =>
      () =>
        op<{ errors: ExecError }>('slow-exec')(async () => {
          started.push(name);
          await clock.sleep(2000);
          return { code: 0, stdout: 'done', stderr: '' };
        });
    const ownerOf = (slot: string): QueuedOwner => ({
      kind: 'gate',
      slot,
      issue: 7,
      cancelled: () => false,
      noteWait: () => op('note')(async () => Promise.resolve()),
    });
    const gate = { gate: 'preflight' };
    const first = run(
      queuedExec(queue, ownerOf('one'), execOf('first'))(input('pnpm', ['p'], gate)),
    );
    await clock.advance(0);
    const plain = run(
      queuedExec(queue, ownerOf('two'), execOf('plain'))(input('pnpm', ['p'], gate)),
    );
    await clock.advance(0);
    const rerun = run(
      queuedExec(
        queue,
        ownerOf('three'),
        execOf('rerun'),
      )(input('node', ['rstest'], { ...gate, heavy: true, follows: true })),
    );
    await clock.advance(0);
    for (let step = 0; step < 8; step += 1) {
      await clock.advance(1000);
      await clock.advance(1);
    }
    expect((await first).kind).toBe('ok');
    expect((await plain).kind).toBe('ok');
    expect((await rerun).kind).toBe('ok');
    expect(started).toStrictEqual(['first', 'rerun', 'plain']);
  });
  it('[HVQ-73] an owner whose background flag is true queues the command as a background job, and a false or absent flag queues a plain one (valid, invalid)', async () => {
    const queued: boolean[] = [];
    const spied = rig();
    const queue: HeavyQueue = {
      waitingSince: () => undefined,
      run: <A, E>(request: HeavyRequest, _cancelled: () => boolean, work: Op<A, E>) => {
        queued.push(request.background === true);
        return op<{ errors: E }>('fake-run')(async (ctx): Promise<Queued<A>> => ({
          kind: 'ran',
          value: await ctx.use(work),
          waitMs: 0,
          runMs: 0,
        }));
      },
    };
    const flagged = queuedExec(queue, spied.owner({ background: () => true }), spied.exec);
    const unflagged = queuedExec(queue, spied.owner({ background: () => false }), spied.exec);
    const absent = queuedExec(queue, spied.owner(), spied.exec);
    await run(flagged(input('pnpm', ['install'])));
    await run(unflagged(input('pnpm', ['install'])));
    await run(absent(input('pnpm', ['install'])));
    expect(queued).toStrictEqual([true, false, false]);
  });

  it('[HVQ-74] a cancelled background job ends as dropped with the heavy queue error (exceptional)', async () => {
    const { queue, exec, owner } = rig();
    const wrapped = queuedExec(
      queue,
      owner({ background: () => true, cancelled: () => true }),
      exec,
    );
    const done = await run(wrapped(input('pnpm', ['install'])));
    expect(done.kind).toBe('failure');
    ok(done.kind === 'failure');
    expect(done.error.message).toBe(DROPPED_TEXT);
  });

  it('[HVQ-136] a scope that ends stops the running job and the waiting job of a slot, and both leave the queue and its lane (exceptional)', async () => {
    const { log, queue, owner } = rig();
    const begun = Promise.withResolvers<undefined>();
    const slow: Exec = () =>
      op<{ errors: ExecError }>('slow-exec')(async (ctx) => {
        begun.resolve(undefined);
        await ctx.sleep(60_000);
        return { code: 0, stdout: '', stderr: '' };
      });
    const wrapped = queuedExec(queue, owner({ beside: true }), slow);
    const round = scope<string>(
      async (children) => {
        children.spawn(attempt(wrapped(input('pnpm', ['one']))));
        children.spawn(attempt(wrapped(input('pnpm', ['two']))));
        await begun.promise;
        return 'a gate failed';
      },
      { onExit: 'abort' },
    );
    expect(await run(round)).toStrictEqual({ kind: 'ok', value: 'a gate failed' });
    expect(queue.spare?.('short')).toBe(true);
    expect(queue.waitingSince('one')).toBeUndefined();
    const count = (name: string): number =>
      log.events.filter((event) => event.event === name).length;
    expect([count('heavy-queued'), count('heavy-started'), count('heavy-ended')]).toStrictEqual([
      2, 1, 1,
    ]);
    const quick = queuedExec(queue, owner(), fakeExec([{ match: ['pnpm'] }]));
    expect((await run(quick(input('pnpm', ['next'])))).kind).toBe('ok');
  });

  it('[HVQ-170] with stepsApart a prepare step of a request is a prepare job, and every other command and an owner without it keep their kind (valid, invalid)', async () => {
    const { log, queue, exec, owner } = rig();
    const install = input('pnpm', ['install'], { prepares: true });
    const asked = owner({ kind: 'request', stepsApart: true });
    await run(queuedExec(queue, asked, exec)(install));
    await run(queuedExec(queue, asked, exec)(input('pnpm', ['nx'])));
    await run(queuedExec(queue, owner({ kind: 'request' }), exec)(install));
    const kinds = log.events
      .filter((event) => event.event === 'heavy-queued')
      .map((event) => event.detail?.['kind']);
    expect(kinds).toStrictEqual(['prepare', 'request', 'request']);
  });
});
