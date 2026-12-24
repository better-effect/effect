import { describe, expect, it } from '@rstest/core';
import type { HarnessPlace } from '@better-effect/zf-harness-contract';
import { fakeHarness } from '@better-effect/zf-harness-contract/testkit';
import { launchKeyOf, rememberLaunch } from '../src/launch-key.ts';
import type { LaunchKeyInput } from '../src/launch-key.ts';
import { launchMemory } from '../src/launch-kit.ts';
import type { LaunchDeps } from '../src/launch-kit.ts';
import type { SessionDeps } from '../src/session-kit.ts';
import { RIG_PLACE, sessionRig } from '../src/testkit/session-kit.ts';

const SLOT = 'mbp-worker-1';
const MODEL = 'claude-sonnet-5-5';
const INPUT: LaunchKeyInput = {
  slot: SLOT,
  harness: 'claude',
  model: MODEL,
  role: 'worker',
  place: RIG_PLACE,
};
const KEY_SHAPE: Readonly<RegExp> = /^[0-9a-f]{64}$/u;

function depsOf(registered: readonly ('claude' | 'codex')[] = ['claude']): SessionDeps {
  return sessionRig({ registered }).deps;
}

function readOnlyDeps(): SessionDeps {
  const base = fakeHarness('claude', {});
  const naming = {
    ...base,
    session: {
      ...base.session,
      startCommand: (input: Parameters<typeof base.session.startCommand>[0]): readonly string[] => [
        'claude',
        ...(input.place.readOnly ?? []).flatMap((folder) => ['--read-only', folder]),
      ],
    },
  };
  return { ...sessionRig().deps, harnessOf: () => naming, harnesses: [naming] };
}

function placeWith(patch: Partial<HarnessPlace>): HarnessPlace {
  return { ...RIG_PLACE, ...patch };
}

function keyOf(deps: SessionDeps, patch: Partial<LaunchKeyInput> = {}): string | undefined {
  return launchKeyOf(deps, { ...INPUT, ...patch });
}

describe('launch key: unit tests generated from this BDD description: Given a slot, a harness, a model, a role and a place, When the runner asks for the launch key, Then the same facts give the same hash of 64 hex digits, another root, another writable folder, another model, another role or another text reply flag gives another key, a read only folder changes the key only for a harness whose start line names it, a harness that is not registered gives no key, a root with a space or a quote still gives a key, and remembering a launch stores the key under the slot or removes the key of the slot when no key exists (ADLKY-01 to ADLKY-08)', () => {
  it('[ADLKY-01] the same slot, harness, model, role and place give the same key of 64 hex digits (valid)', () => {
    const deps = depsOf();
    const first = keyOf(deps);
    expect(first).toMatch(KEY_SHAPE);
    expect(keyOf(deps)).toBe(first);
  });

  it('[ADLKY-02] another root gives another key (valid)', () => {
    const deps = depsOf();
    const other = placeWith({ root: `${RIG_PLACE.root}-2` });
    expect(keyOf(deps, { place: other })).not.toBe(keyOf(deps));
  });

  it('[ADLKY-03] another writable folder gives another key for a confined harness (valid)', () => {
    const deps = depsOf();
    const other = placeWith({ writable: [...RIG_PLACE.writable, '/elsewhere'] });
    expect(keyOf(deps, { place: other })).not.toBe(keyOf(deps));
  });

  it('[ADLKY-04] another read only folder keeps the key of a harness that ignores it and changes the key of a harness that names it (valid)', () => {
    const other = placeWith({ readOnly: ['/guard'] });
    const plain = depsOf();
    expect(keyOf(plain, { place: other })).toBe(keyOf(plain));
    const naming = readOnlyDeps();
    expect(keyOf(naming, { place: other })).not.toBe(keyOf(naming));
  });

  it('[ADLKY-05] another model, another role or another text reply flag gives another key (valid)', () => {
    const deps = depsOf();
    const base = keyOf(deps);
    expect(keyOf(deps, { model: 'claude-opus-5-6' })).not.toBe(base);
    expect(keyOf(deps, { role: 'sweep' })).not.toBe(base);
    expect(keyOf(deps, { place: placeWith({ textReply: true }) })).not.toBe(base);
  });

  it('[ADLKY-06] a harness that is not registered gives no key (invalid)', () => {
    expect(keyOf(depsOf(['codex']))).toBeUndefined();
  });

  it('[ADLKY-07] a root with a space and a quote still gives a key (exceptional)', () => {
    const odd = placeWith({ root: "/tmp/it's here/run 1", writable: ["/tmp/it's here/run 1"] });
    expect(keyOf(depsOf(), { place: odd })).toMatch(KEY_SHAPE);
  });

  it('[ADLKY-08] remembering a launch stores the key under the slot and removes it when no key exists (valid, invalid)', () => {
    const rig = sessionRig({ registered: ['claude'] });
    const deps: LaunchDeps = {
      ...rig.deps,
      exists: () => async () => Promise.resolve({ kind: 'ok', value: true }),
      memory: launchMemory(),
      silenceMs: 1,
    };
    rememberLaunch(deps, INPUT);
    expect(deps.memory.launchKeys.get(SLOT)).toBe(keyOf(deps));
    const lone: LaunchDeps = { ...deps, harnessOf: () => undefined };
    lone.memory.launchKeys.set(SLOT, 'old');
    rememberLaunch(lone, INPUT);
    expect(lone.memory.launchKeys.has(SLOT)).toBe(false);
  });
});
