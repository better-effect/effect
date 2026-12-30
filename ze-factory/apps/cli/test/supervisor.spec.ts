import { EventEmitter } from 'node:events';
import process from 'node:process';
import { describe, expect, it } from '@rstest/core';
import { yieldNow } from '@better-effect/core';
import { fakeClock, ok, op, run } from '@better-effect/kernel';
import type { Clock } from '@better-effect/kernel';
import type { ChildEnd, spawnProcess, SpawnProcessInput } from '@better-effect/zf-host-node';
import type { JSONValue } from '@better-effect/zf-model';
import type { ProcessStartError } from '../src/process-manager.ts';
import { processTargets } from '../src/process-targets.ts';
import { childEnvOf, supervisorEntry } from '../src/supervisor-entry.ts';
import { childArgs, nextStep, supervise } from '../src/supervisor.ts';
import type { SupervisorPorts } from '../src/supervisor.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SECOND = 1000;

function endOf(code: number | null, livedMs = SECOND, signal: string | null = null): ChildEnd {
  return { code, signal, livedMs };
}

interface Rig {
  readonly ports: SupervisorPorts;
  readonly waits: number[];
  readonly events: {
    readonly name: string;
    readonly detail: Readonly<Record<string, JSONValue>>;
  }[];
  readonly starts: number[];
  readonly clock: { now: number };
  readonly flags: { stop: boolean };
}

function rig(next: (restart: number, now: number) => ChildEnd, onWait?: (ms: number) => void): Rig {
  const waits: number[] = [];
  const events: Rig['events'] = [];
  const starts: number[] = [];
  const clock = { now: 0 };
  const flags = { stop: false };
  const ports: SupervisorPorts = {
    start: (restart) =>
      op('fake-start')(async () => {
        starts.push(restart);
        const end = next(restart, clock.now);
        clock.now += end.livedMs;
        return Promise.resolve(end);
      }),
    sleep: (ms) =>
      op('fake-sleep')(async () => {
        waits.push(ms);
        clock.now += ms;
        onWait?.(ms);
        return Promise.resolve();
      }),
    personStopped: () => flags.stop,
    event: (name, detail) => {
      events.push({ name, detail });
    },
  };
  return { ports, waits, events, starts, clock, flags };
}

async function codeOf(target: Rig): Promise<number | undefined> {
  const result = await run(supervise(target.ports));
  return result.kind === 'ok' ? result.value : undefined;
}

describe('supervisor: unit tests generated from this BDD description: Given a supervisor that starts the runner as a child, When the child ends with a code, a signal or a person stops the runner, Then the supervisor starts it again with a growing wait, or ends with the right code; When GitHub gave no answer at the start (77), Then it starts again with a wait of at most one minute, and a first start stays a first start (OUT-10, OUT-11)', () => {
  it('[OUT-10] code 77 starts again also at the first start, and no wait is longer than a minute (valid)', () => {
    expect(
      nextStep(endOf(77), { restart: 0, personStopped: false, backoffMs: 5000 }),
    ).toStrictEqual({
      kind: 'restart',
      waitMs: 5000,
      backoffMs: 10_000,
    });
    expect(
      nextStep(endOf(77), { restart: 4, personStopped: false, backoffMs: 600_000 }),
    ).toMatchObject({ waitMs: 60_000 });
    expect(nextStep(endOf(77), { restart: 4, personStopped: true, backoffMs: 5000 })).toStrictEqual(
      {
        kind: 'end',
        code: 77,
      },
    );
  });

  it('repeated resumes stay immediate and simultaneous outages stay capped with identical schedules', async () => {
    const resumes = rig((restart) => endOf(restart < 100 ? 76 : 0, 1));
    expect(await codeOf(resumes)).toBe(0);
    expect(resumes.waits).toStrictEqual(Array.from({ length: 100 }, () => 0));
    const outages = Array.from({ length: 2 }, () =>
      rig((_, now) => endOf(now < 240_000 ? 77 : 0, 1)),
    );
    await Promise.all(outages.map(codeOf));
    for (const outage of outages)
      expect(outage.waits).toStrictEqual([5000, 10000, 20000, 40000, 60000, 60000, 60000]);
  });

  it('[OUT-11] a first start that meets an outage is started again as a first start (valid)', async () => {
    const target = rig((_restart, now) => endOf(now < 20_000 ? 77 : 0));
    expect(await codeOf(target)).toBe(0);
    expect(new Set(target.starts)).toStrictEqual(new Set([0]));
    expect(target.starts.length).toBeGreaterThan(1);
  });

  it('[AD-SUP-01] exit 75 restarts after 2 s and the backoff goes back to 5 s (valid)', () => {
    expect(
      nextStep(endOf(75), { restart: 0, personStopped: false, backoffMs: 40_000 }),
    ).toStrictEqual({
      kind: 'restart',
      waitMs: 2000,
      backoffMs: 5000,
    });
  });

  it('[RSM-21] exit 76 restarts at once with the first backoff, also after a short life, and a person stop ends with 76 (valid, exceptional)', async () => {
    for (const restart of [0, 7]) {
      expect(
        nextStep(endOf(76), { restart, personStopped: false, backoffMs: 40_000 }),
      ).toStrictEqual({ kind: 'restart', waitMs: 0, backoffMs: 5000 });
    }
    expect(nextStep(endOf(76), { restart: 1, personStopped: true, backoffMs: 5000 })).toStrictEqual(
      { kind: 'end', code: 76 },
    );
    const codes = [4, 76, 4, 0];
    const target = rig((restart) => endOf(codes[restart] ?? 0));
    expect(await codeOf(target)).toBe(0);
    expect(target.waits).toStrictEqual([5000, 0, 5000]);
  });

  it('[AD-SUP-02] exit 4 restarts after 5 s, then after 10 s, then after 20 s (valid)', async () => {
    const target = rig((restart) => (restart < 3 ? endOf(4) : endOf(0)));
    expect(await codeOf(target)).toBe(0);
    expect(target.waits).toStrictEqual([5000, 10_000, 20_000]);
    expect(target.starts).toStrictEqual([0, 1, 2, 3]);
  });

  it('[AD-SUP-03] a crash by SIGSEGV restarts, and the start event names the code and the signal (valid)', async () => {
    const target = rig((restart) => (restart === 0 ? endOf(null, SECOND, 'SIGSEGV') : endOf(0)));
    expect(await codeOf(target)).toBe(0);
    expect(target.events.map((event) => event.name)).toStrictEqual([
      'supervisor-start',
      'supervisor-restart',
      'supervisor-end',
    ]);
    expect(target.events[1]?.detail).toStrictEqual({
      restart: 1,
      code: null,
      signal: 'SIGSEGV',
      waitMs: 5000,
      claimsLive: false,
    });
  });

  it('[AD-SUP-04] exit 0 and 130 end with that code at any restart, and exit 5 ends only the first child (invalid)', () => {
    for (const code of [0, 130]) {
      for (const restart of [0, 4]) {
        expect(
          nextStep(endOf(code), { restart, personStopped: false, backoffMs: 5000 }),
        ).toStrictEqual({
          kind: 'end',
          code,
        });
      }
    }
    expect(nextStep(endOf(5), { restart: 0, personStopped: false, backoffMs: 5000 })).toStrictEqual(
      {
        kind: 'end',
        code: 5,
      },
    );
  });

  it('[AD-SUP-18] exit 5 of a restarted child, a lock that only looks held, restarts with the backoff and a person stop still ends it (exceptional)', () => {
    expect(nextStep(endOf(5), { restart: 2, personStopped: false, backoffMs: 5000 })).toStrictEqual(
      {
        kind: 'restart',
        waitMs: 5000,
        backoffMs: 10_000,
      },
    );
    expect(nextStep(endOf(5), { restart: 2, personStopped: true, backoffMs: 5000 })).toStrictEqual({
      kind: 'end',
      code: 5,
    });
  });

  it('[AD-SUP-05] code 1, 2 and 3 of the first child end, and the same codes of a later child restart (invalid)', () => {
    for (const code of [1, 2, 3]) {
      expect(
        nextStep(endOf(code), { restart: 0, personStopped: false, backoffMs: 5000 }),
      ).toStrictEqual({
        kind: 'end',
        code,
      });
      expect(
        nextStep(endOf(code), { restart: 1, personStopped: false, backoffMs: 5000 }),
      ).toStrictEqual({
        kind: 'restart',
        waitMs: 5000,
        backoffMs: 10_000,
      });
    }
  });

  it('[AD-SUP-06] a person stop ends the supervisor with the code of the child, or 130 when a signal ended it (exceptional)', () => {
    expect(nextStep(endOf(4), { restart: 2, personStopped: true, backoffMs: 5000 })).toStrictEqual({
      kind: 'end',
      code: 4,
    });
    expect(
      nextStep(endOf(null, SECOND, 'SIGTERM'), {
        restart: 2,
        personStopped: true,
        backoffMs: 5000,
      }),
    ).toStrictEqual({ kind: 'end', code: 130 });
  });

  it('[AD-SUP-07] a person signal during the wait ends the wait at once with 130 and starts no child (exceptional)', async () => {
    const target = rig(
      () => endOf(4),
      () => {
        target.flags.stop = true;
      },
    );
    expect(await codeOf(target)).toBe(130);
    expect(target.starts).toStrictEqual([0]);
    expect(target.events.at(-1)).toStrictEqual({
      name: 'supervisor-end',
      detail: { code: 130, signal: null, restart: 0 },
    });
  });

  it('[AD-SUP-08] in 90 days of a crash every hour, exit 4 every 6 hours, exit 75 every day and one exit 1 on a restart, the supervisor never ends and the wait goes back to 5 s after a child that lived 30 minutes (valid)', async () => {
    const target = rig((restart, now) => {
      if (now >= 90 * DAY) return endOf(0, HOUR);
      const hour = Math.floor(now / HOUR) + 1;
      if (restart === 3) return endOf(1, HOUR);
      if (hour % 24 === 0) return endOf(75, HOUR);
      if (hour % 6 === 0) return endOf(4, HOUR);
      return endOf(null, HOUR, 'SIGSEGV');
    });
    expect(await codeOf(target)).toBe(0);
    expect(target.starts.length).toBeGreaterThan(2000);
    const longWaits = target.waits.filter((ms) => ms !== 2000);
    expect(new Set(longWaits)).toStrictEqual(new Set([5000]));
    expect(target.waits.filter((ms) => ms === 2000).length).toBeGreaterThan(80);
    expect(Math.max(...target.waits)).toBeLessThanOrEqual(600_000);
  });

  it('[AD-SUP-09] children that die at once for 90 days wait 5 s, 10 s and so on up to 10 minutes and never more (valid)', async () => {
    const target = rig((_restart, now) => (now >= 90 * DAY ? endOf(0) : endOf(4, SECOND)));
    expect(await codeOf(target)).toBe(0);
    expect(target.waits.slice(0, 9)).toStrictEqual([
      5000, 10_000, 20_000, 40_000, 80_000, 160_000, 320_000, 600_000, 600_000,
    ]);
    expect(Math.max(...target.waits)).toBe(600_000);
    expect(target.events.filter((event) => event.name === 'supervisor-end')).toHaveLength(1);
  });

  it('[AD-SUP-10] a first child that ends with 5 ends with 5, a person signal in a late wait ends with 130, and a first child with a bad flag ends with 2 (invalid, exceptional)', async () => {
    const locked = rig(() => endOf(5));
    expect(await codeOf(locked)).toBe(5);
    expect(locked.waits).toStrictEqual([]);
    const signalled = rig(
      (_restart, now) => endOf(null, HOUR, now > 10 * DAY ? 'SIGKILL' : 'SIGSEGV'),
      () => {
        if (signalled.clock.now > 80 * DAY) signalled.flags.stop = true;
      },
    );
    expect(await codeOf(signalled)).toBe(130);
    const usage = rig(() => endOf(2));
    expect(await codeOf(usage)).toBe(2);
    expect(usage.waits).toStrictEqual([]);
  });

  it('[AD-SUP-12] --setup is dropped from the first restart on, and no other word is (valid)', () => {
    const args = ['--setup', '--once', '--base-ref', 'origin/x'];
    expect(childArgs(args, 0)).toStrictEqual(args);
    expect(childArgs(args, 1)).toStrictEqual(['--once', '--base-ref', 'origin/x']);
  });

  it('[AD-SUP-13] the child env keeps the variables, adds the restart count, and drops undefined values (valid, invalid)', () => {
    expect(childEnvOf({ PATH: '/bin', GONE: undefined }, 3)).toStrictEqual({
      PATH: '/bin',
      AGENT_DIRECTOR_RESTART: '3',
    });
  });

  it('[ADSU-47] a commit that the supervisor went back from is named to the child (valid)', () => {
    expect(childEnvOf({}, 4, 'bad')).toStrictEqual({
      AGENT_DIRECTOR_RESTART: '4',
      AGENT_DIRECTOR_BAD_COMMIT: 'bad',
    });
  });

  it('[AD-SUP-20] a failed first check with live claims is tried again as a first start after 5 s, 10 s and so on up to 60 s, and ends the supervisor when no claim is live any more (valid, exceptional)', async () => {
    const target = rig(() => endOf(1));
    const heals: (ChildEnd | undefined)[] = [];
    const code = await run(
      supervise({
        ...target.ports,
        beforeStart: ({ last }) =>
          op('fake-heal')(async () => {
            heals.push(last);
            return Promise.resolve();
          }),
        claimsLive: () => op('fake-live')(async () => Promise.resolve(target.clock.now < 200_000)),
      }),
    );
    expect(code.kind === 'ok' ? code.value : undefined).toBe(1);
    expect(target.waits).toStrictEqual([5000, 10_000, 20_000, 40_000, 60_000, 60_000]);
    expect(new Set(target.starts)).toStrictEqual(new Set([0]));
    expect(heals.every((last) => last === undefined)).toBe(true);
    expect(target.events[1]).toStrictEqual({
      name: 'supervisor-restart',
      detail: { restart: 0, code: 1, signal: null, waitMs: 5000, claimsLive: true },
    });
  });

  it('[AD-SUP-21] with live claims a crash waits at most 60 s, and a usage error, no go, a held lock and a stop of a person still end the first child (valid, invalid)', () => {
    const input = { restart: 6, personStopped: false, backoffMs: 320_000 };
    expect(nextStep(endOf(4), { ...input, claimsLive: true })).toStrictEqual({
      kind: 'restart',
      waitMs: 60_000,
      backoffMs: 120_000,
    });
    expect(nextStep(endOf(4), { ...input, claimsLive: false })).toMatchObject({ waitMs: 320_000 });
    for (const code of [2, 3, 5]) {
      expect(nextStep(endOf(code), { ...input, restart: 0, claimsLive: true })).toStrictEqual({
        kind: 'end',
        code,
      });
    }
    expect(
      nextStep(endOf(1), { ...input, restart: 0, personStopped: true, claimsLive: true }),
    ).toStrictEqual({ kind: 'end', code: 1 });
  });

  it('[AD-SUP-19] the child starts without the Nx root and the editor sockets of the shell, so a terminal of an editor can start the runner (exceptional)', () => {
    const child = childEnvOf(
      { PATH: '/bin', NX_WORKSPACE_ROOT_PATH: '/main', VSCODE_IPC_HOOK_CLI: '/tmp/x' },
      0,
    );
    expect(child).toStrictEqual({
      PATH: '/bin',
      AGENT_DIRECTOR_RESTART: '0',
    });
  });
});

interface FakeChild {
  readonly input: SpawnProcessInput;
  ended: (end: ChildEnd) => void;
  termed: number;
}

describe('supervisor entry: unit tests generated from this BDD description: Given the supervisor wired to a fake spawner and a fake signal target, When the child ends or a signal comes, Then SIGTERM is forwarded once, SIGINT never, and a person stop ends the supervisor after the child', () => {
  function entryRig(): {
    readonly target: EventEmitter;
    readonly children: FakeChild[];
    readonly lines: string[];
    readonly entry: () => ReturnType<typeof supervisorEntry>;
  } {
    const target = new EventEmitter();
    const children: FakeChild[] = [];
    const lines: string[] = [];
    const clock: Clock = {
      now: () => 0,
      sleep: async () => Promise.resolve(),
    };
    const spawn = (input: SpawnProcessInput): ReturnType<typeof spawnProcess> => {
      const { promise: done, resolve } = Promise.withResolvers<ChildEnd>();
      const child: FakeChild = { input, ended: resolve, termed: 0 };
      children.push(child);
      return ok({
        done,
        term: () => {
          child.termed += 1;
          return true;
        },
      });
    };
    return {
      target,
      children,
      lines,
      entry: () =>
        supervisorEntry({
          args: ['--setup'],
          env: { PATH: '/bin' },
          target,
          clock,
          event: () => undefined,
          say: (line) => {
            lines.push(line);
          },
          spawn,
          targets: processTargets(),
        }),
    };
  }

  it('a parent-only SIGINT stops restarts without terminating the active child', async () => {
    const rigged = entryRig();
    const running = run(rigged.entry());
    await yieldNow();
    rigged.target.emit('SIGINT');
    await yieldNow();
    expect(rigged.children[0]?.termed).toBe(0);
    rigged.children[0]?.ended(endOf(4));
    expect(await running).toMatchObject({ kind: 'failure', error: { code: 4 } });
    expect(rigged.children).toHaveLength(1);
    expect(rigged.target.eventNames()).toStrictEqual([]);
  });

  it('[AD-SUP-14] SIGTERM is forwarded to the child once, SIGINT never, and the supervisor ends with the code of the child (exceptional)', async () => {
    const rigged = entryRig();
    const running = run(rigged.entry());
    await yieldNow();
    rigged.target.emit('SIGINT');
    rigged.target.emit('SIGTERM');
    rigged.target.emit('SIGTERM');
    await yieldNow();
    expect(rigged.children[0]?.termed).toBe(1);
    rigged.children[0]?.ended(endOf(0));
    const result = await running;
    expect(result.kind).toBe('ok');
    expect(rigged.children).toHaveLength(1);
    expect(rigged.target.listenerCount('SIGTERM')).toBe(0);
  });

  it('[AD-SUP-15] a restart passes no --setup and the restart number, and SIGHUP changes nothing (valid)', async () => {
    const rigged = entryRig();
    const running = run(rigged.entry());
    await yieldNow();
    rigged.target.emit('SIGHUP');
    rigged.children[0]?.ended(endOf(75, SECOND));
    for (let turn = 0; turn < 200 && rigged.children.length < 2; turn += 1) {
      await yieldNow();
    }
    expect(rigged.children[0]?.input.args).toStrictEqual(['--setup']);
    expect(rigged.children[1]?.input.args).toStrictEqual([]);
    expect(rigged.children[1]?.input.env['AGENT_DIRECTOR_RESTART']).toBe('1');
    expect(rigged.lines[0]).toBe(
      'contribute: the runner ended (code 75, signal none); it starts again in 2 s',
    );
    rigged.children[1]?.ended(endOf(0));
    expect((await running).kind).toBe('ok');
  });

  it('[AD-SUP-16] a real child that ends with 4 is started again with the restart number, and a second child that ends with 0 ends the supervisor with 0 (valid)', async () => {
    const target = new EventEmitter();
    const names: string[] = [];
    const clock: Clock = { now: () => 0, sleep: async () => Promise.resolve() };
    const result = await run(
      supervisorEntry({
        args: [],
        env: { PATH: process.env['PATH'] },
        target,
        clock,
        event: (name) => {
          names.push(name);
        },
        say: () => undefined,
        targets: {
          supervisor: processTargets().supervisor,
          director: [
            process.execPath,
            '-e',
            'process.exit(process.env.AGENT_DIRECTOR_RESTART === "0" ? 4 : 0)',
            process.execPath,
          ],
        },
      }),
    );
    expect(result.kind).toBe('ok');
    expect(names).toStrictEqual([
      'supervisor-start',
      'process-launch',
      'process-spawned',
      'process-end',
      'supervisor-restart',
      'process-launch',
      'process-spawned',
      'process-end',
      'supervisor-end',
    ]);
  });

  it('[AD-SUP-17] a restarted child that ends with 75 within a minute waits like a crash, and a long-lived child or the first child restarts after 2 s (exceptional)', () => {
    const quick = nextStep(endOf(75, SECOND), {
      restart: 2,
      personStopped: false,
      backoffMs: 10_000,
    });
    expect(quick).toStrictEqual({ kind: 'restart', waitMs: 10_000, backoffMs: 20_000 });
    const longLived = nextStep(endOf(75, HOUR), {
      restart: 2,
      personStopped: false,
      backoffMs: 10_000,
    });
    expect(longLived).toStrictEqual({ kind: 'restart', waitMs: 2000, backoffMs: 5000 });
    const first = nextStep(endOf(75, SECOND), {
      restart: 0,
      personStopped: false,
      backoffMs: 10_000,
    });
    expect(first).toStrictEqual({ kind: 'restart', waitMs: 2000, backoffMs: 5000 });
  });

  it('[RNW-10] after 75 and 76 the supervisor renews itself with the next restart number, and after a crash it does not (valid, exceptional)', async () => {
    const places: unknown[] = [];
    const ends = [endOf(76), endOf(1), endOf(75), endOf(0)];
    const target = rig((restart) => ends[restart] ?? endOf(0));
    const renew: SupervisorPorts['renew'] = (place) =>
      op('fake-renew')(async () => {
        places.push(place);
        return Promise.resolve(undefined);
      });
    await run(supervise({ ...target.ports, renew }));
    expect(places).toStrictEqual([
      { restart: 1, last: endOf(76) },
      { restart: 3, last: endOf(75) },
    ]);
    expect(target.starts).toStrictEqual([0, 1, 2, 3]);
  });

  it('[RNW-11] a renewed supervisor goes on at the given restart and hands the last end to the heal, so no start asks for go (valid)', async () => {
    const seen: unknown[] = [];
    const target = rig(() => endOf(0));
    const beforeStart: SupervisorPorts['beforeStart'] = (place) =>
      op('fake-before')(async () => {
        seen.push(place);
        return Promise.resolve();
      });
    const from = { restart: 7, last: endOf(76) };
    await run(supervise({ ...target.ports, from, beforeStart }));
    expect(target.starts).toStrictEqual([7]);
    expect(seen).toStrictEqual([from]);
    expect(target.events[0]).toStrictEqual({ name: 'supervisor-renewed', detail: { restart: 7 } });
  });

  it('[RNW-12] a child that lived the healthy time sets the wait back, and a shorter life doubles it (valid, invalid)', async () => {
    const minute = 60 * SECOND;
    const lives = [1, 1, 12, 1].map((minutes) => endOf(4, minutes * minute));
    const target = rig((restart) => lives[restart] ?? endOf(0));
    const stableMs: SupervisorPorts['stableMs'] = () =>
      op('fake-stable')(async () => Promise.resolve(10 * minute));
    await run(supervise({ ...target.ports, stableMs }));
    expect(target.waits).toStrictEqual([5000, 10_000, 5000, 10_000]);
  });

  it('[RNW-13] the code that a renewal gives ends the old supervisor, and no more child starts (valid)', async () => {
    const target = rig(() => endOf(76));
    const renew: SupervisorPorts['renew'] = () => op('fake-renew')(async () => Promise.resolve(78));
    const result = await run(supervise({ ...target.ports, renew }));
    expect(result.kind === 'ok' && result.value).toBe(78);
    expect(target.starts).toStrictEqual([0]);
  });
});

describe('signal handling across supervisor phases', () => {
  it('wakes a sleeping retry and removes every listener', async () => {
    const target = new EventEmitter();
    const clock = fakeClock();
    let starts = 0;
    const running = run(
      supervisorEntry({
        target,
        clock,
        targets: processTargets(),
        args: [],
        env: {},
        say: () => undefined,
        event: () => undefined,
        spawn: () => {
          starts += 1;
          return ok({ done: Promise.resolve(endOf(4)), term: () => true });
        },
      }),
    );
    await yieldNow();
    expect(clock.pending()).toStrictEqual([5000]);
    target.emit('SIGTERM');
    expect(await running).toMatchObject({ kind: 'failure', error: { code: 130 } });
    expect(starts).toBe(1);
    expect(clock.pending()).toStrictEqual([]);
    expect(target.eventNames()).toStrictEqual([]);
  });

  it('forwards a TERM received during renewed supervisor publication once and observes close even after failed delivery', async () => {
    const target = new EventEmitter();
    const targets = processTargets();
    const events: string[] = [];
    const child = Promise.withResolvers<ChildEnd>();
    const entries: unknown[] = [];
    let terms = 0;
    const running = run(
      supervisorEntry({
        target,
        clock: { now: () => 0, sleep: async () => Promise.resolve() },
        targets,
        args: [],
        env: {},
        say: () => undefined,
        event: (name) => {
          events.push(name);
        },
        renew: (_, next) =>
          op<{ errors: ProcessStartError }>('renew-test')(
            async (ctx) => (await ctx.use(next.start({}))).code ?? 1,
          ),
        spawn: ({ entry }) => {
          entries.push(entry);
          if (entry === targets.director)
            return ok({ done: Promise.resolve(endOf(76)), term: () => true });
          target.emit('SIGTERM');
          target.emit('SIGTERM');
          return ok({
            done: child.promise,
            term: () => {
              terms += 1;
              return false;
            },
          });
        },
      }),
    );
    await yieldNow();
    expect(entries).toStrictEqual([targets.director, targets.supervisor]);
    expect(terms).toBe(1);
    expect(events).toContain('process-control-failed');
    expect(target.listenerCount('SIGTERM')).toBe(1);
    child.resolve(endOf(0));
    expect((await running).kind).toBe('ok');
    expect(target.eventNames()).toStrictEqual([]);
  });
});
