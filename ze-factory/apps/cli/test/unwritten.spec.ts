import { unreachable } from '@better-effect/core';
import { err, run as runOp } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { corePort } from '@better-effect/zf-session-host-herdr';
import { CoreError, valueOp } from '@better-effect/zf-model';
import { launchMemory, sendOrder } from '@better-effect/zf-sessions';
import type { LaunchDeps } from '@better-effect/zf-sessions';
import type { SessionHost } from '@better-effect/zf-session-host-contract';
import {
  result,
  rpcError,
  scriptedCore,
  KNOWN_PROGRAMS,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  SAMPLE_SLOT,
  sampleRun,
  sampleSlot,
  sampleState,
} from '@better-effect/zf-testkit';
import type { Scripted, Sent } from '@better-effect/zf-testkit';
import type { Rig, WrapCore } from '@better-effect/zf-sessions/testkit';
import { callsOf, drive, SERVER, sessionRig, valueOf } from '@better-effect/zf-sessions/testkit';

function errorOf(settled: Result<unknown, CoreError>): CoreError {
  return settled.kind === 'failure'
    ? settled.error
    : unreachable(`expected a failure, got ${settled.kind}`);
}

const ORDER_FILE = `${SAMPLE_RUN_DIR}/work-order.md`;
const OURS = {
  name: 's1',
  address: 't1',
  state: 'live',
  labels: { ad: 'agent-director', 'ad-slot': 's1' },
  foreground: { pid: 5, name: 'zsh', argv: ['zsh', '-l'], cwd: '/repo' },
  status: null,
  turn: 0,
};

function guardFailed(code: string): WrapCore {
  return (base) => ({
    ...base,
    send: (name, text) => async (ctx) => {
      if (text.includes(SAMPLE_RUN)) {
        return err(new CoreError({ message: `guard ${code}`, code, unwritten: true }));
      }
      return base.send(name, text)(ctx);
    },
  });
}

function rigOf(wrap: WrapCore): Rig {
  return sessionRig({
    state: sampleState({
      slots: [
        sampleSlot({
          phase: 'ordered',
          session: { state: 'cleared', clearedAt: null, startedIn: SERVER, lastTryAt: null },
          run: sampleRun(),
        }),
      ],
    }),
    core: {
      coreId: SERVER,
      agents: [{ name: SAMPLE_SLOT, address: 't1', kind: 'claude', status: 'idle', turn: 0 }],
    },
    wrap,
  });
}

function depsOf(rig: Rig): LaunchDeps {
  return {
    ...rig.deps,
    exists: (path) => valueOp(path === ORDER_FILE),
    memory: launchMemory(),
    silenceMs: 900_000,
  };
}

async function order(rig: Rig) {
  return drive(
    sendOrder(depsOf(rig), { slot: SAMPLE_SLOT, ownership: 'own', coreId: SERVER })({}),
    rig.clock,
  );
}

describe('unwritten sends: unit tests generated from this BDD description: Given a send whose guard (terminal.get) fails before anything is typed, When the adapter and the launch handle the failure, Then the error says that nothing was written, the launch keeps the order unsent and waits for the next call, and a failure of the send itself is still treated as maybe written, so the launch waits as an unverified send and types nothing again', () => {
  const rigged = (
    script: (sent: Sent) => Scripted,
  ): { readonly port: SessionHost; readonly sent: Sent[] } => {
    const scripted = scriptedCore(script);
    return {
      port: corePort({
        command: ['hc'],
        exec: scripted.exec,
        harnessOf: KNOWN_PROGRAMS,
        instance: 'test-instance',
      }),
      sent: scripted.sent,
    };
  };

  it('[ADUW-01] a guard that fails or finds a terminal that is not ours marks the error unwritten, for send, keys and label (invalid)', async () => {
    const exec: readonly Scripted[] = [
      { kind: 'exec-error', reason: 'timeout' },
      { kind: 'exec-error', reason: 'not-installed' },
      { kind: 'raw', stdout: 'not json' },
      rpcError('unavailable'),
      result({ ...OURS, labels: {} }),
    ];
    const codes: string[] = [];
    for (const answer of exec) {
      const { port } = rigged(() => answer);
      for (const source of [port.send('s1', 'x'), port.keys('s1', ['esc']), port.label('s1', {})]) {
        const failure = errorOf(await runOp(source));
        expect(failure.unwritten).toBe(true);
        codes.push(failure.code);
      }
    }
    expect(codes).toStrictEqual([
      'no-answer',
      'no-answer',
      'no-answer',
      'not-installed',
      'not-installed',
      'not-installed',
      'bad-json',
      'bad-json',
      'bad-json',
      'unavailable',
      'unavailable',
      'unavailable',
      'not_ours',
      'not_ours',
      'not_ours',
    ]);
  });

  it('[ADUW-02] a failure of the send itself after a good guard is not marked: it may have written (exceptional)', async () => {
    const guard = ['terminal.get', 'terminal.label'];
    const { port } = rigged((line) =>
      guard.includes(line.method) ? result(OURS) : rpcError('no-answer'),
    );
    const failure = errorOf(await runOp(port.send('s1', 'x')));
    expect(failure.code).toBe('no-answer');
    expect(failure.unwritten).toBeUndefined();
  });

  it.each(['not_ours', 'unavailable', 'no-answer', 'bad-json', 'not-installed'])(
    '[ADUW-03] a guard failure %s before the order is typed keeps the order unsent: the phase is ordered and the session is not used (invalid)',
    async (code) => {
      const rig = rigOf(guardFailed(code));
      const outcome = await order(rig);
      expect(valueOf(outcome)).toStrictEqual({ kind: 'waiting', why: `fake-host: ${code}` });
      const record = rig.cell.get().slots[0];
      expect(record?.phase).toBe('ordered');
      expect(record?.session.state).toBe('cleared');
      expect(record?.run?.promptSentAt).toBeNull();
      expect(callsOf(rig.core, 'keys')).toHaveLength(0);
    },
  );

  it('[ADUW-04] the same code from the send itself still counts as delivered, and the proof decides (valid)', async () => {
    const rig = rigOf((base) => ({
      ...base,
      send: (name, text) => async (ctx) => {
        if (!text.includes(SAMPLE_RUN)) return base.send(name, text)(ctx);
        return err(new CoreError({ message: 'late', code: 'no-answer' }));
      },
    }));
    const outcome = await order(rig);
    expect(valueOf(outcome)).toStrictEqual({ kind: 'waiting', why: 'send-unverified' });
    expect(rig.cell.get().slots[0]?.phase).toBe('launched');
  });
});
