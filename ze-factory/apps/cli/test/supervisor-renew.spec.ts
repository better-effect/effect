import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { DEFAULT_START, StateError } from '@better-effect/zf-model';
import type { JSONValue } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import { sampleConfig } from '@better-effect/zf-testkit';
import { newHealState } from '../src/supervisor-heal.ts';
import {
  handoverOf,
  orphanWatch,
  ownEnv,
  renewer,
  settingsOf,
  startsAgain,
} from '../src/supervisor-renew.ts';

const VARIABLE = 'AGENT_DIRECTOR_HANDOVER';
const PLACE = Object.freeze({ restart: 4, last: { code: 76, signal: null, livedMs: 900_000 } });
const ENTRY = Object.freeze(['node', 'main.ts']);
const heal = () => ({ ...newHealState(), startHead: 'a1', lastGood: 'b2', fails: 1 });

interface Case {
  readonly on?: boolean;
  readonly loads?: number;
  readonly launched?: boolean;
  readonly writes?: boolean;
  readonly ends?: readonly (number | null)[];
  readonly stopped?: boolean;
  readonly kept?: string;
}

interface Tried {
  readonly events: {
    readonly name: string;
    readonly detail: Readonly<Record<string, JSONValue>>;
  }[];
  readonly loads: string[];
  readonly envs: Readonly<Record<string, string>>[];
  readonly written: string[];
  readonly code: number | undefined;
}

async function renewed(given: Case): Promise<Tried> {
  const tried: Omit<Tried, 'code'> = { events: [], loads: [], envs: [], written: [] };
  const exec: Exec = (command) =>
    op('fake-exec')(async () => {
      tried.loads.push(command.args.join(' '));
      return Promise.resolve({ code: given.loads ?? 0, stdout: '', stderr: 'no module x' });
    });
  const settings = { ...DEFAULT_START, renewSupervisor: given.on ?? true };
  const renew = renewer({
    env: { PATH: '/bin', AGENT_DIRECTOR_CHILD: '1' },
    entry: ENTRY,
    exec,
    settings: () => op('fake-settings')(async () => Promise.resolve(settings)),
    heal: heal(),
    event: (name, detail) => {
      tried.events.push({ name, detail });
    },
    file: {
      read: () => op('fake-read')(async () => Promise.resolve(given.kept)),
      write: (text) =>
        op<{ errors: StateError }>('fake-write')(async (ctx) => {
          tried.written.push(text);
          const error = new StateError({ message: 'full', file: 'x', problems: [] });
          return Promise.resolve(given.writes === false ? ctx.fail(error) : undefined);
        }),
    },
    launched: () => given.launched ?? false,
  });
  const ends = given.ends ?? [0];
  const result = await run(
    renew(PLACE, {
      start: (env) =>
        op('fake-start')(async () => {
          tried.envs.push(env);
          const code = ends[tried.envs.length - 1] ?? null;
          return Promise.resolve({ code, signal: null, livedMs: 1 });
        }),
      personStopped: () => given.stopped ?? false,
    }),
  );
  return { ...tried, code: result.kind === 'ok' ? result.value : undefined };
}

describe('renewal of the supervisor: unit tests generated from this BDD description: Given a supervisor whose child ended for newer code, When start.renewSupervisor is on and the new code loads, Then the first supervisor starts a new one with the restart number, the last end and the state of the heal, waits for it and ends with its code, and a later one hands over with a file and code 78; When the code does not load, the setting is off or the file cannot be written, Then the old supervisor goes on; When a child has lost its supervisor and ends for a restart, Then it may become one', () => {
  it('[RNW-01] the new code is loaded first, then a new supervisor gets the handover and no mark of the old one, and its code is the end (valid)', async () => {
    const tried = await renewed({ ends: [130] });
    expect(tried.loads).toStrictEqual(['main.ts --help']);
    expect(tried.envs.map((env) => Object.keys(env).toSorted())).toStrictEqual([
      [VARIABLE, 'PATH'],
    ]);
    expect(handoverOf(tried.envs[0] ?? {})).toStrictEqual({ ...PLACE, heal: heal() });
    expect(tried.code).toBe(130);
  });

  it('[RNW-02] code that does not load is never taken, and the event has the reason (invalid)', async () => {
    const tried = await renewed({ loads: 1 });
    expect(tried).toMatchObject({ envs: [], written: [], code: undefined });
    expect(tried.events).toStrictEqual([
      { name: 'supervisor-renew-refused', detail: { restart: 4, why: 'no module x' } },
    ]);
  });

  it('[RNW-03] with the setting off nothing is loaded and nothing starts (valid)', async () => {
    expect(await renewed({ on: false })).toMatchObject({ loads: [], envs: [], code: undefined });
  });

  it('[RNW-04] a supervisor that was started by another one writes the handover and ends with 78; when the write fails it goes on (valid, exceptional)', async () => {
    const good = await renewed({ launched: true });
    expect(good).toMatchObject({ envs: [], code: 78 });
    expect(handoverOf({ [VARIABLE]: good.written[0] })).toStrictEqual({ ...PLACE, heal: heal() });
    const bad = await renewed({ launched: true, writes: false });
    expect(bad.code).toBeUndefined();
    expect(bad.events.map((each) => each.name)).toStrictEqual(['supervisor-renew-refused']);
  });

  it('[RNW-14] the first supervisor starts the next one after each 78 with the file, so there are never more than two (valid)', async () => {
    const tried = await renewed({ ends: [78, 78, 0], kept: '{"restart":9}' });
    expect(tried.envs.map((env) => handoverOf(env)?.restart)).toStrictEqual([4, 9, 9]);
    expect(tried.code).toBe(0);
    const lost = await renewed({ ends: [78, 0] });
    expect(handoverOf(lost.envs[1] ?? {})?.restart).toBe(1);
  });

  it('[RNW-15] a stop of a person starts no new supervisor, and one that a signal killed ends with 1 (exceptional)', async () => {
    expect(await renewed({ stopped: true })).toMatchObject({ envs: [], code: 130 });
    expect((await renewed({ ends: [null] })).code).toBe(1);
  });

  it('[RNW-05] a broken handover is a restart too, so it never waits for a go; no handover is a first start (exceptional)', () => {
    for (const text of ['', '{', '[]', '{"restart":0}', '{"restart":"x","last":{},"heal":5}']) {
      expect(handoverOf({ [VARIABLE]: text })).toStrictEqual({
        restart: 1,
        last: undefined,
        heal: newHealState(),
      });
    }
    expect(handoverOf({})).toBeUndefined();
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
    const settingsFor = async (text: string | undefined, args = ['--config', 'c.json']) => {
      const settings = settingsOf({
        args,
        read: () => op('fake-read')(async () => Promise.resolve(text)),
      });
      const found = await run(settings());
      return found.kind === 'ok' ? found.value : undefined;
    };
    const text = JSON.stringify({ ...sampleConfig(), start: { renewSupervisor: true } });
    expect(await settingsFor(text)).toStrictEqual({ ...DEFAULT_START, renewSupervisor: true });
    expect(await settingsFor(undefined)).toStrictEqual(DEFAULT_START);
    expect(await settingsFor('{')).toStrictEqual(DEFAULT_START);
    expect(await settingsFor(text, [])).toStrictEqual(DEFAULT_START);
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
