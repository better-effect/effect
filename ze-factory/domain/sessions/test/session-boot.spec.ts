import { ok } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { booted, coreWhy, envProven, harnessLine, startDialogs } from '../src/session-boot.ts';
import type { BootInput } from '../src/session-boot.ts';
import { sampleSlot, sampleState } from '@better-effect/zf-testkit';
import type { Rig, WrapCore } from '../src/testkit/session-kit.ts';
import { callsOf, drive, failing, RIG_PLACE, SERVER } from '../src/testkit/session-kit.ts';
import { dialogRig } from './support/dialog-rig.ts';

const FIRST = 'mbp-worker-1';
const SONNET = 'claude-sonnet-5-5';
const TRUST = 'Do you trust the files in this folder?\n1. Yes\n2. No';
const UNKNOWN = 'Choose a theme\n 1. Dark\n 2. Light';
function typedHarness(text: string): boolean {
  return text.startsWith('/bin/sh -c ') && text.includes("'claude'");
}

const INPUT: BootInput = { slot: FIRST, harness: 'claude', model: SONNET, place: RIG_PLACE };
const LAUNCHER = `/bin/sh -c 'cd "$1" && shift && exec "$@"' ad-start '${RIG_PLACE.root}'`;

function shellRig(over: { readonly wrap?: WrapCore; readonly shell?: 'posix' | 'fish' } = {}): Rig {
  return dialogRig({
    state: sampleState({ slots: [sampleSlot()] }),
    core: { coreId: SERVER, terminals: [{ name: FIRST, address: 't1' }] },
    ...(over.wrap === undefined ? {} : { wrap: over.wrap }),
    ...(over.shell === undefined ? {} : { shell: over.shell }),
  });
}

function afterHarnessLine(act: (base: Parameters<WrapCore>[0], name: string) => void): WrapCore {
  return (base) => ({
    ...base,
    send: (name, text) => async () => {
      if (!typedHarness(text)) return base.send(name, text)({});
      const sent = await base.send(name, text)({});
      act(base, name);
      return sent;
    },
  });
}

function keysAnswerIdle(): WrapCore {
  return (base) => ({
    ...base,
    keys: (name, keys) => async () => {
      const sent = await base.keys(name, keys)({});
      base.setStatus(name, 'idle');
      base.setScreen(name, `claude model ${SONNET}`);
      return sent;
    },
  });
}

function both(...list: readonly WrapCore[]): WrapCore {
  return (base) => {
    let port = base;
    for (const wrap of list) port = Object.assign({}, port, wrap(port));
    return port;
  };
}

describe('session boot: unit tests generated from this BDD description: Given a terminal that holds a login shell, When the environment line is proven and the harness line is typed, Then each word of the harness line is quoted, the shell must print the mark of the nonce, a status that stays unknown is read from the screen, a known start dialog gets its keys, an unknown dialog needs a person, and a harness that does not appear or does not settle gives a reason and no false start', () => {
  it('[AD-HRC-50] the harness line is the launcher with the root of the place, the command and each start argument, each word in single quotes (valid)', () => {
    const rig = shellRig();
    expect(harnessLine(rig.deps, INPUT)).toBe(
      `${LAUNCHER} 'claude' '--model' '${SONNET}' '--permission-mode' 'bypassPermissions' '-n' '${FIRST}' '--add-dir' '${RIG_PLACE.writable[0] ?? ''}' '--add-dir' '${RIG_PLACE.writable[1] ?? ''}'`,
    );
    expect(coreWhy(rig.deps, 'not_found')).toBe('fake-host: not_found');
  });

  it('[AD-HRC-51] the env proof holds when the shell prints the mark of the nonce, and fails with the reason when it does not or when the screen cannot be read (valid, invalid, exceptional)', async () => {
    const rig = shellRig();
    await rig.core.send(FIRST, "printf 'ad-env-%s-%s\\n' ok n1")({});
    expect(await drive(envProven(rig.deps, FIRST, 'n1')({}), rig.clock)).toStrictEqual({
      kind: 'ok',
      value: { ok: true },
    });
    expect(await drive(envProven(rig.deps, FIRST, 'n2')({}), rig.clock)).toStrictEqual({
      kind: 'ok',
      value: { ok: false, why: 'the shell of the terminal did not answer' },
    });
    const broken = shellRig({ wrap: (base) => ({ ...base, read: () => failing('failed') }) });
    expect(await drive(envProven(broken.deps, FIRST, 'n1')({}), broken.clock)).toStrictEqual({
      kind: 'ok',
      value: { ok: false, why: 'fake-host: failed' },
    });
  });

  it('[AD-HRC-52] a refused harness line gives the code and the message, and no label is set; an accepted one sets the harness label (invalid, valid)', async () => {
    const refused = shellRig({
      wrap: (base) => ({ ...base, send: () => failing('timeout') }),
    });
    const stopped = await drive(booted(refused.deps, INPUT)({}), refused.clock);
    expect(stopped).toStrictEqual({
      kind: 'ok',
      value: {
        go: false,
        result: { start: 'not-started', why: 'timeout: fake timeout' },
      },
    });
    expect(callsOf(refused.core, 'label')).toHaveLength(0);
    const rig = shellRig();
    const idle = await drive(booted(rig.deps, INPUT)({}), rig.clock);
    expect(idle).toStrictEqual({ kind: 'ok', value: { go: true } });
    expect(callsOf(rig.core, 'label')).toStrictEqual([[FIRST, { 'ad-harness': 'claude' }]]);
  });

  it('[AD-HRC-53] a harness that never appears is not started after five seconds, with the reason that it exited at start (invalid)', async () => {
    const rig = shellRig({
      wrap: (base) => ({
        ...base,
        send: (name, text) =>
          typedHarness(text) ? async () => Promise.resolve(ok(undefined)) : base.send(name, text),
      }),
    });
    const result = await drive(booted(rig.deps, INPUT)({}), rig.clock);
    expect(result).toStrictEqual({
      kind: 'ok',
      value: { go: false, result: { start: 'not-started', why: 'the harness exited at start' } },
    });
  });

  it('[AD-HRC-54] a status that stays unknown for ten seconds with a known start dialog on the screen gets the keys of the dialog (valid)', async () => {
    const rig = shellRig({
      wrap: both(
        afterHarnessLine((base, name) => {
          base.setStatus(name, 'unknown');
          base.setScreen(name, TRUST);
        }),
        keysAnswerIdle(),
      ),
    });
    const result = await drive(booted(rig.deps, INPUT)({}), rig.clock);
    expect(result).toStrictEqual({ kind: 'ok', value: { go: true } });
    expect(callsOf(rig.core, 'keys')).toStrictEqual([[FIRST, ['enter']]]);
  });

  it('[AD-HRC-55] a harness that stays working for the whole start time is read for a dialog at the end: an unknown screen needs a person with one warning (invalid)', async () => {
    const rig = shellRig({
      wrap: afterHarnessLine((base, name) => {
        base.setStatus(name, 'working');
        base.setScreen(name, UNKNOWN);
      }),
    });
    const result = await drive(booted(rig.deps, INPUT)({}), rig.clock);
    expect(result).toStrictEqual({
      kind: 'ok',
      value: {
        go: false,
        result: {
          start: 'needs-person',
          why: 'unknown start dialog: 2. Light',
          screen: UNKNOWN,
        },
      },
    });
    expect(rig.log.warnings).toStrictEqual([`agent-director: ${FIRST} waits for you: 2. Light`]);
    expect(callsOf(rig.core, 'label')).toContainEqual([FIRST, { 'ad-summary': 'needs you' }]);
    expect(callsOf(rig.core, 'keys')).toHaveLength(0);
  });

  it('[AD-HRC-56] a dialog answer after which the harness is gone, or a refused key, or a status that never settles each stop the start with a reason (invalid, exceptional)', async () => {
    const gone = shellRig({
      wrap: both(
        afterHarnessLine((base, name) => {
          base.setStatus(name, 'blocked');
          base.setScreen(name, TRUST);
        }),
        (base) => ({
          ...base,
          keys: (name, keys) => async () => {
            const sent = await base.keys(name, keys)({});
            base.exitHarness(name);
            return sent;
          },
        }),
      ),
    });
    const exited = await drive(booted(gone.deps, INPUT)({}), gone.clock);
    expect(exited).toStrictEqual({
      kind: 'ok',
      value: {
        go: false,
        result: { start: 'not-started', why: 'the harness exited after trust-folder' },
      },
    });
    const refused = shellRig({
      wrap: both(
        afterHarnessLine((base, name) => {
          base.setStatus(name, 'blocked');
          base.setScreen(name, TRUST);
        }),
        (base) => ({ ...base, keys: () => failing('failed') }),
      ),
    });
    const stuck = await drive(startDialogs(refused.deps, INPUT)({}), refused.clock);
    expect(stuck.kind).toBe('ok');
    const never = shellRig({
      wrap: both(
        afterHarnessLine((base, name) => {
          base.setStatus(name, 'blocked');
          base.setScreen(name, TRUST);
        }),
        (base) => ({
          ...base,
          keys: (name, keys) => async () => {
            const sent = await base.keys(name, keys)({});
            base.setStatus(name, 'working');
            return sent;
          },
        }),
      ),
    });
    const settled = await drive(booted(never.deps, INPUT)({}), never.clock);
    expect(settled).toMatchObject({
      kind: 'ok',
      value: { go: false, result: { start: 'not-started' } },
    });
  });
});
