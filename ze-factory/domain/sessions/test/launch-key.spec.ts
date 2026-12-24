import { describe, expect, it } from '@rstest/core';
import type { HarnessPlace } from '@better-effect/zf-harness-contract';
import { fakeHarness } from '@better-effect/zf-harness-contract/testkit';
import {
  DIFF_VALUE_MAX,
  START_LINE_FIELD,
  forgetLaunch,
  launchDiffOf,
  launchFactsOf,
  launchKeyOf,
  rememberLaunch,
} from '../src/launch-key.ts';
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

describe('launch key: unit tests generated from this BDD description: Given a slot, a harness, a model, a role and a place, When the runner asks for the launch key, Then the same facts give the same hash of 64 hex digits, another root, another writable folder, another model, another role or another text reply flag gives another key, a read only folder changes the key only for a harness whose start line names it, a harness that is not registered gives no key, a root with a space or a quote still gives a key, and remembering a launch stores the key under the slot or removes the key of the slot when no key exists, and the difference of two launches names each field with its old and its new value (ADLKY-01 to ADLKY-11)', () => {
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
    expect(lone.memory.launchFacts.has(SLOT)).toBe(false);
  });

  it('[ADLKY-09] the difference names only the fields that changed, with the old and the new value (valid)', () => {
    const old = launchFactsOf({ ...INPUT, place: placeWith({ readOnly: ['/main', '/old'] }) });
    const now = launchFactsOf({
      ...INPUT,
      model: 'claude-opus-5-6',
      place: placeWith({ readOnly: ['/main'] }),
    });
    expect(launchDiffOf(old, now)).toStrictEqual([
      { field: 'model', old: INPUT.model, new: 'claude-opus-5-6' },
      { field: 'readOnly', old: '/main /old', new: '/main' },
    ]);
  });

  it('[ADLKY-10] equal facts with another key name only the start line and show no text of it, and unknown old facts say so (invalid)', () => {
    const facts = launchFactsOf(INPUT);
    expect(launchDiffOf(facts, facts)).toStrictEqual([{ field: START_LINE_FIELD }]);
    expect(launchDiffOf(undefined, facts)).toStrictEqual([{ field: 'unknown' }]);
  });

  it('[ADLKY-11] a long value is cut, a field that the old launch lacks is null, and a forgotten launch leaves neither key nor facts (exceptional)', () => {
    const now = launchFactsOf({ ...INPUT, place: placeWith({ root: `/${'r'.repeat(1000)}` }) });
    const partial = Object.fromEntries(Object.entries(now).filter(([field]) => field !== 'root'));
    expect(launchDiffOf(partial, now)).toStrictEqual([
      { field: 'root', old: null, new: now['root']?.slice(0, DIFF_VALUE_MAX) },
    ]);
    const memory = launchMemory();
    memory.launchKeys.set(SLOT, 'key');
    memory.launchFacts.set(SLOT, now);
    forgetLaunch({ memory }, SLOT);
    expect([memory.launchKeys.size, memory.launchFacts.size]).toStrictEqual([0, 0]);
  });
});
