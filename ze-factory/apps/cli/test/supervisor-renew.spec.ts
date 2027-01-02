import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { DEFAULT_START, StateError } from '@better-effect/zf-model';
import type { JSONValue } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import { sampleConfig } from '@better-effect/zf-testkit';
import { processTargets } from '../src/process-targets.ts';
import { newHealState } from '../src/supervisor-heal.ts';
import { readLaunch, readLegacy } from '../src/handover.ts';
import { orphanWatch, ownEnv, renewer, settingsOf, startsAgain } from '../src/supervisor-renew.ts';

const VARIABLE = 'AGENT_DIRECTOR_HANDOVER';
const ATTEMPT = 'b22dd994-62aa-44ec-9539-f367cd480ba3';
const PLACE = Object.freeze({ restart: 4, last: { code: 76, signal: null, livedMs: 900_000 } });
const heal = () => ({
  ...newHealState(),
  startHead: 'a'.repeat(40),
  lastGood: 'b'.repeat(40),
  fails: 1,
});

interface Case {
  readonly on?: boolean;
  readonly loads?: number;
  readonly legacy?: boolean;
  readonly writes?: boolean;
  readonly stopped?: boolean;
  readonly orphan?: boolean;
  readonly stopOnWrite?: boolean;
}

async function renewed(given: Case) {
  const events: { name: string; detail: Readonly<Record<string, JSONValue>> }[] = [];
  const loads: string[] = [];
  const written: string[] = [];
  let stopped = given.stopped ?? false;
  const exec: Exec = (command) =>
    op('fake-exec')(async () => {
      loads.push(command.args.join(' '));
      return Promise.resolve({ code: given.loads ?? 0, stdout: '', stderr: 'no module x' });
    });
  const settings = { ...DEFAULT_START, renewSupervisor: given.on ?? true };
  const renew = renewer({
    targets: processTargets(),
    exec,
    settings: () => op('fake-settings')(async () => Promise.resolve(settings)),
    heal: heal(),
    event: (name, detail) => {
      events.push({ name, detail });
    },
    write: (text) =>
      op<{ errors: StateError }>('fake-write')(async (ctx) => {
        written.push(text);
        if (given.stopOnWrite) stopped = true;
        const error = new StateError({ message: 'full', file: 'x', problems: [] });
        return Promise.resolve(given.writes === false ? ctx.fail(error) : undefined);
      }),
    attempt: given.legacy ? undefined : ATTEMPT,
    hasParent: () => !given.orphan,
  });
  const result = await run(renew(PLACE, () => stopped));
  expect(result.kind).toBe('ok');
  return { events, loads, written, code: result.kind === 'ok' ? result.value : undefined };
}

describe('supervisor renewal transfers state to the waiting CLI', () => {
  it('[RNW-01] probes the dedicated supervisor entry before returning the versioned handover', async () => {
    const tried = await renewed({});
    expect(tried.loads).toHaveLength(1);
    expect(tried.loads[0]).toContain('/supervisor-main.ts');
    expect(tried.loads[0]).toContain('await import(');
    expect(readLaunch(tried.written[0] ?? '')).toStrictEqual({
      attempt: ATTEMPT,
      from: { ...PLACE, heal: heal() },
    });
    expect(tried.code).toBe(78);
  });

  it('[RNW-02] code that does not load is never taken, and the event has the reason (invalid)', async () => {
    const tried = await renewed({ loads: 1 });
    expect(tried).toMatchObject({ written: [], code: undefined });
    expect(tried.events).toStrictEqual([
      { name: 'supervisor-renew-refused', detail: { restart: 4, why: 'no module x' } },
    ]);
  });

  it('[RNW-03] when disabled or orphaned the supervisor continues locally', async () => {
    for (const flags of [{ on: false }, { orphan: true }])
      expect(await renewed(flags)).toMatchObject({ loads: [], written: [], code: undefined });
  });

  it('[RNW-04] a pre-upgrade launcher receives the original encoding and failed writes keep control local', async () => {
    const good = await renewed({ legacy: true });
    expect(good.code).toBe(78);
    expect(readLegacy(good.written[0] ?? '')).toStrictEqual({ ...PLACE, heal: heal() });
    const bad = await renewed({ writes: false });
    expect(bad.code).toBeUndefined();
    expect(bad.events.map((each) => each.name)).toStrictEqual(['supervisor-renew-refused']);
  });

  it('[RNW-STOP] stop requests before or during write suppress renewal', async () => {
    for (const flags of [{ stopped: true }, { stopOnWrite: true }])
      expect((await renewed(flags)).code).toBe(130);
  });

  it('[RNW-06] the own env drops the marks of the runner and the values that are missing (valid)', () => {
    const env = {
      A: 'x',
      AGENT_DIRECTOR_RESTART: '3',
      AGENT_DIRECTOR_BAD_COMMIT: 'c',
      B: undefined,
    };
    expect(ownEnv({ ...env, [VARIABLE]: '{}' })).toStrictEqual({ A: 'x' });
  });

  it('[RNW-07] a child with no supervisor starts again for newer code and after a fault, and never after a stop of a person (valid, invalid)', () => {
    const again = [
      { exit: 76, reason: 'self-update' },
      { exit: 75, reason: 'self-update' },
      { exit: 4, reason: 'runner-error' },
    ];
    const never = [
      { exit: 76, reason: 'resume' },
      { exit: 0, reason: 'drain' },
      { exit: 5, reason: 'locked' },
      { exit: 130, reason: 'now' },
    ];
    expect(again.map(startsAgain)).toStrictEqual([true, true, true]);
    expect(never.map(startsAgain)).toStrictEqual([false, false, false, false]);
  });

  it('[RNW-08] the settings come from the file of --config, and a missing or a broken file gives the old behaviour (valid, exceptional)', async () => {
    const settingsFor = async (text: string | undefined, config?: string) => {
      const settings = settingsOf({
        config,
        read: () => op('fake-read')(async () => Promise.resolve(text)),
      });
      const found = await run(settings());
      return found.kind === 'ok' ? found.value : undefined;
    };
    const text = JSON.stringify({ ...sampleConfig(), start: { renewSupervisor: true } });
    expect(await settingsFor(text, 'c.json')).toStrictEqual({
      ...DEFAULT_START,
      renewSupervisor: true,
    });
    expect(await settingsFor(undefined, 'c.json')).toStrictEqual(DEFAULT_START);
    expect(await settingsFor('{', 'c.json')).toStrictEqual(DEFAULT_START);
    expect(await settingsFor(text)).toStrictEqual(DEFAULT_START);
  });

  it('[RNW-09] only a child whose parent changed, with the setting on and an end that starts again, becomes the supervisor (valid, invalid, exceptional)', () => {
    const endFor = (parent: number, exit: number, renews: boolean): unknown => {
      const start = renews ? { ...DEFAULT_START, renewSupervisor: true } : undefined;
      const ref = { parent: 10 };
      const orphan = orphanWatch(() => ref.parent);
      ref.parent = parent;
      orphan.note({ exit, reason: 'self-update', livedMs: 5, start });
      return orphan.end();
    };
    expect(endFor(1, 76, true)).toStrictEqual({ code: 76, signal: null, livedMs: 5 });
    expect(endFor(10, 76, true)).toBeUndefined();
    expect(endFor(1, 76, false)).toBeUndefined();
    expect(endFor(1, 0, true)).toBeUndefined();
    expect(orphanWatch(() => 1).end()).toBeUndefined();
  });
});
