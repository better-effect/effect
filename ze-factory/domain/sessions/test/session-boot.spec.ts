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
const TRUST_WHY =
  'trust-folder: Claude Code asks to trust this folder. Do the one-time trust step in ai-sdlc/humans-readme/prerequisites.md.';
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

describe('session boot: unit tests generated from this BDD description: Given a terminal that holds a login shell, When the environment line is proven and the harness line is typed, Then each word of the harness line is quoted, the shell must print the mark of the nonce, a status that stays unknown is read from the screen, a known start screen gets no key and needs a person with its step, an unknown screen needs a person, and a harness that does not appear or does not settle gives a reason and no false start', () => {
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

  it('[AD-HRC-54] a status that stays unknown for ten seconds with a known start screen gets no key and the start needs a person with the step of the screen (invalid)', async () => {
    const rig = shellRig({
      wrap: afterHarnessLine((base, name) => {
        base.setStatus(name, 'unknown');
        base.setScreen(name, TRUST);
      }),
    });
    const result = await drive(booted(rig.deps, INPUT)({}), rig.clock);
    expect(result).toStrictEqual({
      kind: 'ok',
      value: { go: false, result: { start: 'needs-person', why: TRUST_WHY, screen: TRUST } },
    });
    expect(callsOf(rig.core, 'keys')).toStrictEqual([]);
    expect(rig.log.events.filter((event) => event.event === 'start-screen-known')).toStrictEqual([
      { slot: FIRST, event: 'start-screen-known', detail: { screen: 'trust-folder' } },
    ]);
    expect(rig.log.events.map((event) => event.event)).not.toContain('dialog-answered');
    expect(callsOf(rig.core, 'label')).toContainEqual([FIRST, { 'ad-summary': 'needs you' }]);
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

  it('[AD-HRC-56] a blocked harness on a known start screen, a direct read of the start screen and a harness that stays working all end with no key sent (invalid, exceptional)', async () => {
    const blocked = shellRig({
      wrap: afterHarnessLine((base, name) => {
        base.setStatus(name, 'blocked');
        base.setScreen(name, TRUST);
      }),
    });
    const stopped = await drive(booted(blocked.deps, INPUT)({}), blocked.clock);
    expect(stopped).toStrictEqual({
      kind: 'ok',
      value: { go: false, result: { start: 'needs-person', why: TRUST_WHY, screen: TRUST } },
    });
    expect(callsOf(blocked.core, 'keys')).toStrictEqual([]);
    const direct = shellRig();
    direct.core.setScreen(FIRST, TRUST);
    const stuck = await drive(startDialogs(direct.deps, INPUT)({}), direct.clock);
    expect(stuck).toStrictEqual({
      kind: 'ok',
      value: { go: false, result: { start: 'needs-person', why: TRUST_WHY, screen: TRUST } },
    });
    expect(callsOf(direct.core, 'keys')).toStrictEqual([]);
    const never = shellRig({
      wrap: afterHarnessLine((base, name) => {
        base.setStatus(name, 'working');
        base.setScreen(name, 'a plain screen');
      }),
    });
    const settled = await drive(booted(never.deps, INPUT)({}), never.clock);
    expect(settled).toMatchObject({
      kind: 'ok',
      value: { go: false, result: { start: 'needs-person' } },
    });
    expect(callsOf(never.core, 'keys')).toStrictEqual([]);
  });

  it('[ADSN-01] a harness that stays working ends the start after the start time of the deps: 30 seconds gives an end after 30 seconds, and the default gives 120 seconds (valid)', async () => {
    const wrapped = afterHarnessLine((base, name) => {
      base.setStatus(name, 'working');
      base.setScreen(name, UNKNOWN);
    });
    const short = shellRig({ wrap: wrapped });
    const from = short.clock.now();
    await drive(
      booted({ ...short.deps, times: { ...short.deps.times, startSeconds: 30 } }, INPUT)({}),
      short.clock,
    );
    const shortMs = short.clock.now() - from;
    expect(shortMs).toBeGreaterThanOrEqual(30_000);
    expect(shortMs).toBeLessThan(60_000);
    const normal = shellRig({ wrap: wrapped });
    const begin = normal.clock.now();
    await drive(booted(normal.deps, INPUT)({}), normal.clock);
    const normalMs = normal.clock.now() - begin;
    expect(normalMs).toBeGreaterThanOrEqual(120_000);
    expect(normalMs).toBeLessThan(150_000);
  });
});
