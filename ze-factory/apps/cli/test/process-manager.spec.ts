import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_RELEASE_DEADLINE_MS, yieldNow } from '@better-effect/core';
import { err, fakeClock, ok, op, run, scope } from '@better-effect/kernel';
import { cancellation } from '@better-effect/kernel/internal';
import { ProcessLaunchFailed, SPAWN_FAILED } from '@better-effect/zf-host-node';
import type { ChildEnd } from '@better-effect/zf-host-node';
import { EXIT } from '@better-effect/zf-model';
import type { ProcessStartError } from '../src/process-manager.ts';
import { processManager } from '../src/process-manager.ts';
import { processTargets } from '../src/process-targets.ts';
import { supervisorEntry } from '../src/supervisor-entry.ts';

const END: ChildEnd = Object.freeze({ code: 0, signal: null, livedMs: 300 });
const BUSY = Object.freeze({ kind: 'failure', error: Object.freeze({ name: 'ProcessBusy' }) });

function rig(onSpawn?: () => void) {
  const events: string[] = [];
  const clock = fakeClock();
  const child = Promise.withResolvers<ChildEnd>();
  const calls = { terms: 0, starts: 0 };
  const manager = processManager({
    targets: processTargets(),
    clock,
    personStopped: () => false,
    event: (name) => {
      events.push(name);
    },
    spawn: () => {
      calls.starts += 1;
      onSpawn?.();
      return ok({
        done: child.promise,
        term: () => {
          calls.terms += 1;
          return true;
        },
      });
    },
  });
  return { events, clock, child, calls, manager };
}

describe('one managed process per supervisor', () => {
  it('reserves both targets before spawn and releases only after close', async () => {
    const attempts: Promise<unknown>[] = [];
    const { manager, child, calls } = rig(() => {
      attempts.push(run(manager.startSupervisor([], {})));
    });
    const running = run(manager.startDirector([], {}));
    expect(await Promise.all(attempts)).toMatchObject([BUSY]);
    expect(await run(manager.startDirector([], {}))).toMatchObject(BUSY);
    child.resolve(END);
    expect(await running).toStrictEqual(ok(END));
    expect(await run(manager.startSupervisor([], {}))).toStrictEqual(ok(END));
    expect(calls.starts).toBe(2);
  });

  it('a delayed termination cannot reach a successor', async () => {
    const { manager, child, calls } = rig();
    const first = run(manager.startDirector([], {}));
    const delayed = manager.terminateCurrent();
    child.resolve(END);
    await first;
    const second = run(manager.startSupervisor([], {}));
    await run(delayed);
    expect(await second).toStrictEqual(ok(END));
    expect(calls.terms).toBe(0);
    expect(await run(manager.startDirector([], {}))).toMatchObject({
      kind: 'ok',
      value: { code: EXIT.interrupted },
    });
  });

  it('a definitive launch failure releases the reservation without an implicit retry', async () => {
    let starts = 0;
    const manager = processManager({
      targets: processTargets(),
      clock: fakeClock(),
      personStopped: () => false,
      event: () => undefined,
      spawn: () =>
        ++starts === 1
          ? err(new ProcessLaunchFailed())
          : ok({ done: Promise.resolve(END), term: () => true }),
    });
    expect(await run(manager.startDirector([], {}))).toMatchObject({
      kind: 'ok',
      value: { signal: SPAWN_FAILED },
    });
    expect(starts).toBe(1);
    expect(await run(manager.startSupervisor([], {}))).toStrictEqual(ok(END));
  });

  for (const phase of ['launch', 'wait']) {
    it(`cancel during ${phase} retains ownership after the stop deadline`, async () => {
      const stop = cancellation();
      const { manager, child, clock, calls, events } = rig(
        phase === 'launch' ? stop.abort : undefined,
      );
      const running = run(manager.startDirector([], {}), {}, { signal: stop.signal });
      if (phase === 'wait') stop.abort();
      await yieldNow();
      expect(calls.terms).toBe(1);
      expect(await run(manager.startSupervisor([], {}))).toMatchObject(BUSY);
      await clock.advance(DEFAULT_RELEASE_DEADLINE_MS);
      expect((await running).kind).toBe('aborted');
      expect(events).toStrictEqual(['process-launch', 'process-stop-overdue']);
      expect(await run(manager.startDirector([], {}))).toMatchObject(BUSY);
      child.resolve(END);
      await yieldNow();
      expect(events).toStrictEqual(['process-launch', 'process-stop-overdue', 'process-end']);
      expect(await run(manager.startSupervisor([], {}))).toMatchObject({
        kind: 'ok',
        value: { code: EXIT.interrupted },
      });
      expect(calls).toStrictEqual({ starts: 1, terms: 1 });
      expect(clock.pending()).toStrictEqual([]);
    });
  }

  it('an abandoned scope cannot authorize a replacement before the child closes', async () => {
    const { manager, clock, child, events } = rig();
    const outcome = run(
      scope<undefined, ProcessStartError>(
        async (group) => {
          group.spawn(manager.startDirector([], {}));
          return Promise.resolve(undefined);
        },
        { abandonAfter: 10 },
      ),
      {},
      { clock },
    );
    await yieldNow();
    await clock.advance(10);
    expect((await outcome).kind).toBe('defect');
    expect(await run(manager.startSupervisor([], {}))).toMatchObject(BUSY);
    child.resolve(END);
    await yieldNow();
    expect(events).toStrictEqual(['process-launch', 'process-end']);
    expect(clock.pending()).toStrictEqual([]);
  });

  it('a stop while reserving a launch prevents spawn', async () => {
    let stopped = false;
    let starts = 0;
    const manager = processManager({
      targets: processTargets(),
      clock: fakeClock(),
      personStopped: () => stopped,
      event: () => {
        stopped = true;
      },
      spawn: () => {
        starts += 1;
        return err(new ProcessLaunchFailed());
      },
    });
    expect(await run(manager.startDirector([], {}))).toMatchObject({
      kind: 'ok',
      value: { code: EXIT.interrupted },
    });
    expect(starts).toBe(0);
  });

  it('forwards a stop just once, cancels the deadline on close and permits no successor', async () => {
    const { manager, child, clock, calls, events } = rig();
    const running = run(manager.startSupervisor([], {}));
    await run(manager.terminateCurrent());
    await run(manager.terminateCurrent());
    expect(clock.pending()).toHaveLength(1);
    child.resolve(END);
    expect(await running).toStrictEqual(ok(END));
    await clock.advance(DEFAULT_RELEASE_DEADLINE_MS);
    expect(events).toStrictEqual(['process-launch', 'process-end']);
    expect(await run(manager.startDirector([], {}))).toMatchObject({
      kind: 'ok',
      value: { code: EXIT.interrupted },
    });
    expect(calls).toStrictEqual({ starts: 1, terms: 1 });
  });

  for (const phase of ['heal', 'spawn']) {
    it(`a missing director during ${phase} terminates with one revision diagnostic`, async () => {
      const folder = mkdtempSync(path.join(tmpdir(), 'zf-checkout-'));
      try {
        const file = path.join(folder, 'director-main.ts');
        writeFileSync(file, '');
        const events: string[] = [];
        const result = await run(
          supervisorEntry({
            target: new EventEmitter(),
            args: [],
            env: {},
            clock: fakeClock(),
            say: () => undefined,
            event: (name) => {
              events.push(name);
            },
            targets: { ...processTargets(), director: [process.execPath, file] },
            revision: () => 'bad-revision',
            beforeStart: () =>
              op('test-heal')(async () => {
                if (phase === 'heal') rmSync(file);
                return Promise.resolve();
              }),
            spawn: () => {
              rmSync(file);
              return ok({ done: Promise.resolve({ ...END, code: EXIT.check }), term: () => true });
            },
          }),
        );
        expect(result).toMatchObject({
          kind: 'failure',
          error: {
            code: EXIT.fault,
            line: 'contribute: incompatible revision bad-revision: missing director executable',
          },
        });
        expect(events.filter((name) => name === 'supervisor-end')).toHaveLength(1);
        expect(events).not.toContain('supervisor-restart');
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    });
  }
});
