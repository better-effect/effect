import { ok } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { CORE_CODES } from '@better-effect/zf-model';
import type { Agent } from '@better-effect/zf-session-host-contract';
import { sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { endHarness, endHarnessState, transientCode } from '../src/session-harness-exit.ts';
import { drive, failing, SERVER, sessionRig, valueOf } from '../src/testkit/session-kit.ts';
import type { Rig, RigOptions } from '../src/testkit/session-kit.ts';

const FIRST = 'mbp-worker-1';

function agentOf(): Agent {
  return { name: FIRST, address: 't1', kind: 'claude', status: 'idle', turn: 0 };
}

function rigOf(over: Partial<RigOptions> = {}): Rig {
  return sessionRig({
    state: sampleState({
      slots: [
        sampleSlot({
          session: { state: 'used', clearedAt: null, startedIn: SERVER, lastTryAt: null },
          phase: 'free',
        }),
      ],
    }),
    core: { coreId: SERVER, agents: [agentOf()] },
    ...over,
  });
}

async function stateOf(rig: Rig) {
  return valueOf(
    await drive(endHarnessState(rig.deps, { target: FIRST, harness: 'claude' })({}), rig.clock),
  );
}

describe('session harness exit: unit tests generated from this BDD description: Given a harness that runs in a terminal, When its own exit keys are typed and the agent is read until it is gone, Then the state is exited when the agent is gone or the terminal is gone, running when the agent stays or the answer is no blip, and core-error when the session host answers with a blip code, so that a caller can tell a harness that stays from a session host that did not answer', () => {
  it('[ADHX-01] an agent that is gone after the exit keys is exited, and the boolean form says true (valid)', async () => {
    const rig = rigOf();
    expect(await stateOf(rig)).toBe('exited');
    const again = rigOf();
    expect(
      valueOf(
        await drive(endHarness(again.deps, { target: FIRST, harness: 'claude' })({}), again.clock),
      ),
    ).toBe(true);
  });

  it('[ADHX-02] an agent that stays for the whole wait is running, and the boolean form says false (invalid)', async () => {
    const rig = rigOf({
      wrap: (base) => ({ ...base, keys: () => async () => Promise.resolve(ok(undefined)) }),
    });
    expect(await stateOf(rig)).toBe('running');
    const again = rigOf({
      wrap: (base) => ({ ...base, keys: () => async () => Promise.resolve(ok(undefined)) }),
    });
    expect(
      valueOf(
        await drive(endHarness(again.deps, { target: FIRST, harness: 'claude' })({}), again.clock),
      ),
    ).toBe(false);
  });

  it('[ADHX-03] a blip code on the keys is core-error, and the boolean form says false (exceptional)', async () => {
    const rig = rigOf();
    rig.core.failNext('keys', CORE_CODES.unavailable);
    expect(await stateOf(rig)).toBe('core-error');
    const again = rigOf();
    again.core.failNext('keys', CORE_CODES.unavailable);
    expect(
      valueOf(
        await drive(endHarness(again.deps, { target: FIRST, harness: 'claude' })({}), again.clock),
      ),
    ).toBe(false);
  });

  it('[ADHX-04] a blip code while the agent is awaited is core-error (exceptional)', async () => {
    let reads = 0;
    const rig = rigOf({
      wrap: (base) => ({
        ...base,
        agent: (name) => {
          reads += 1;
          return reads === 1 ? base.agent(name) : failing(CORE_CODES.busy);
        },
        keys: () => async () => Promise.resolve(ok(undefined)),
      }),
    });
    expect(await stateOf(rig)).toBe('core-error');
  });

  it('[ADHX-05] a terminal that is not found on the keys or on the agent read is exited (valid)', async () => {
    const onKeys = rigOf({
      wrap: (base) => ({ ...base, keys: () => failing(CORE_CODES.notFound) }),
    });
    expect(await stateOf(onKeys)).toBe('exited');
    const onAgent = rigOf({
      wrap: (base) => ({
        ...base,
        keys: () => async () => Promise.resolve(ok(undefined)),
        agent: () => failing(CORE_CODES.finished),
      }),
    });
    expect(await stateOf(onAgent)).toBe('exited');
  });

  it('[ADHX-06] an answer that is no blip and no not-found is running (invalid)', async () => {
    const rig = rigOf({ wrap: (base) => ({ ...base, keys: () => failing(CORE_CODES.notOurs) }) });
    expect(await stateOf(rig)).toBe('running');
  });

  it('[ADHX-07] a harness with no exit keys known waits for the agent and is running when it stays (exceptional)', async () => {
    const rig = rigOf({ registered: ['codex'] });
    expect(
      valueOf(
        await drive(endHarnessState(rig.deps, { target: FIRST, harness: 'claude' })({}), rig.clock),
      ),
    ).toBe('running');
  });

  it('[ADHX-08] transientCode is true for each blip code and false for the rest (valid, invalid)', () => {
    for (const code of [
      CORE_CODES.noAnswer,
      CORE_CODES.notInstalled,
      CORE_CODES.unavailable,
      CORE_CODES.failed,
      CORE_CODES.busy,
      CORE_CODES.badJson,
      CORE_CODES.cancelled,
    ]) {
      expect(transientCode(code)).toBe(true);
    }
    for (const code of [
      CORE_CODES.notFound,
      CORE_CODES.finished,
      CORE_CODES.blocked,
      CORE_CODES.notOurs,
      CORE_CODES.statusMismatch,
      '',
    ]) {
      expect(transientCode(code)).toBe(false);
    }
  });
});
