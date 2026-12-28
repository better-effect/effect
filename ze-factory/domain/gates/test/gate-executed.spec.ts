import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model';
import type { GateAnswer, GateAsk } from '@better-effect/zf-ports';
import { runGates } from '../src/gates.ts';
import { LINT_RED_LOG } from './support/ci-bench.ts';
import { gate, gateNamesOf, logsOf, setup, whyOf } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';

const LOCAL_GATES = ['clean-tree', 'has-commits', 'vocabulary', 'lint-types', 'api-report'];
const CHANGED: NonNullable<Setup['git']> = { diff: 'packages/core/src/a.ts\n' };
const PASS: GateAnswer = { kind: 'ran', code: 0, log: '', runId: 41, source: 'started' };

interface Remote {
  readonly answer: (ask: GateAsk) => GateAnswer;
  readonly unwritable?: boolean;
  readonly setup?: Setup;
}

async function remoteGate(remote: Remote) {
  const made = setup({
    git: CHANGED,
    ...remote.setup,
    input: { localGates: LOCAL_GATES, ...remote.setup?.input },
  });
  const asks: GateAsk[] = [];
  const closed: unknown[] = [];
  const written = new Map<string, string>();
  const deps = {
    ...made.deps,
    remote: {
      executor: {
        run: (ask: GateAsk) => async () => {
          asks.push(ask);
          return Promise.resolve(ok(remote.answer(ask)));
        },
        close: (item: unknown) => async () => {
          closed.push(item);
          return Promise.resolve(ok(undefined));
        },
      },
      writeLog: (file: string, text: string) => async () => {
        if (remote.unwritable === true) {
          return Promise.resolve(err(new StateError({ message: 'full', file, problems: [] })));
        }
        written.set(file, text);
        return Promise.resolve(ok(undefined));
      },
    },
  };
  const done = await run(runGates(deps, made.input));
  const result = done.kind === 'ok' ? done.value : ({ kind: 'failed', cause: done.kind } as const);
  const events = made.log.events.filter((event) => event.event.startsWith('gate-remote-'));
  return { made, result, asks, closed, written, events };
}

describe('a gate that another executor runs: unit tests generated from this BDD description: Given the gates of a round and an executor, When the executor passes each command, Then no local command starts for it, one event is written for each and the executor is closed once (GEX-01); When it fails a command, Then the log excerpt is the finding of the gate and the log file holds it (GEX-02); When it gives a fallback, a log with no Nx verdict, or a log that cannot be written, Then the same command runs on this machine and an event names the cause (GEX-03, GEX-04); When it does not take a gate, Then the local command runs with no event (GEX-05); When there is no executor, Then each command runs on this machine as before (GEX-06); When it answers the clean room, Then a pass and a count of shared lines are the verdict, and a failure with no count runs on this machine (GEX-07, GEX-08)', () => {
  it('[GEX-01] a pass of the executor is a pass of the gate and starts no local command (valid)', async () => {
    const found = await remoteGate({ answer: () => PASS });
    expect(found.result.kind).toBe('pass');
    expect(found.asks.map((ask) => [ask.gate, ask.step])).toStrictEqual([
      ['vocabulary', 'vocabulary'],
      ['lint-types', 'lint-types-repository'],
      ['lint-types', 'lint-types'],
      ['api-report', 'api-report'],
    ]);
    expect(gateNamesOf(found.made)).toStrictEqual([]);
    expect(found.events).toHaveLength(4);
    expect(found.events[0]).toMatchObject({
      event: 'gate-remote-ended',
      detail: { gate: 'vocabulary', code: 0, runId: 41, source: 'started' },
    });
    expect(found.closed).toStrictEqual([{ stage: 'green', issue: 3570 }]);
  });

  it('[GEX-02] a failure of the executor gives the error of its log as the finding (invalid)', async () => {
    const found = await remoteGate({
      answer: (ask) => (ask.step === 'lint-types' ? { ...PASS, code: 1, log: LINT_RED_LOG } : PASS),
    });
    expect(found.result).toMatchObject({ kind: 'follow-up', gate: 'lint-types' });
    expect(whyOf(found.result)).toContain('packages/core/src/a.ts:3:7: Unexpected any');
    const [log = ''] = logsOf(found.result);
    expect(log).toMatch(/gate-1-lint-types\.log$/u);
    expect(found.written.get(log)).toBe(LINT_RED_LOG);
    expect(gateNamesOf(found.made)).toStrictEqual([]);
    expect(found.closed).toHaveLength(1);
  });

  it('[GEX-03] a fallback runs the same command on this machine and names the cause (exceptional)', async () => {
    const found = await remoteGate({ answer: () => ({ kind: 'fallback', why: 'late' }) });
    expect(found.result.kind).toBe('pass');
    expect(gateNamesOf(found.made)).toStrictEqual([
      'vocabulary',
      'lint-types-repository',
      'lint-types',
      'api-report',
    ]);
    expect(found.events[0]).toMatchObject({
      event: 'gate-remote-fallback',
      detail: { gate: 'vocabulary', step: 'vocabulary', why: 'late' },
    });
  });

  it('[GEX-04] a failure with no Nx verdict and a log that cannot be written run on this machine (invalid, exceptional)', async () => {
    const unread = await remoteGate({
      answer: () => ({ ...PASS, code: 1, log: 'pnpm: command not found' }),
    });
    expect(unread.result.kind).toBe('pass');
    expect(gateNamesOf(unread.made)).toHaveLength(4);
    expect(unread.events[0]?.detail).toMatchObject({ why: 'the log has no Nx verdict' });
    const full = await remoteGate({ answer: () => PASS, unwritable: true });
    expect(full.result.kind).toBe('pass');
    expect(gateNamesOf(full.made)).toHaveLength(4);
    expect(full.events[0]?.detail).toMatchObject({ why: 'the log cannot be written' });
  });

  it('[GEX-05] a gate that the executor does not take runs on this machine with no event (valid)', async () => {
    const found = await remoteGate({ answer: () => ({ kind: 'not-asked' }) });
    expect(found.result.kind).toBe('pass');
    expect(gateNamesOf(found.made)).toHaveLength(4);
    expect(found.events).toStrictEqual([]);
  });

  it('[GEX-06] with no executor each command runs on this machine as before (valid)', async () => {
    const plain = await gate({ git: CHANGED, input: { localGates: LOCAL_GATES } });
    expect(plain.result.kind).toBe('pass');
    expect(gateNamesOf(plain.s)).toStrictEqual([
      'vocabulary',
      'lint-types-repository',
      'lint-types',
      'api-report',
    ]);
    const heavy = plain.s.exec.calls.filter((call) => call.heavy === true);
    expect(heavy.map((call) => call.gate)).toStrictEqual([
      'vocabulary',
      'lint-types',
      'lint-types',
      'api-report',
    ]);
    expect(new Set(plain.s.log.events.map((event) => event.event))).toStrictEqual(
      new Set(['gate-ran']),
    );
  });

  it('[GEX-07] the clean room passes and fails by the answer of the executor and starts no local command (valid, invalid)', async () => {
    const localGates = ['clean-tree', 'has-commits', 'clean-room'];
    const passed = await remoteGate({ answer: () => PASS, setup: { input: { localGates } } });
    expect(passed.result.kind).toBe('pass');
    expect(passed.asks.map((ask) => [ask.gate, ask.step])).toStrictEqual([
      ['clean-room', 'clean-room'],
    ]);
    expect(gateNamesOf(passed.made)).toStrictEqual([]);
    const log =
      '/wt/a.ts:1 copies upstream /up/b.ts:9, 12 lines, 90 tokens\nclean-room: 12 shared lines';
    const failed = await remoteGate({
      answer: () => ({ ...PASS, code: 1, log }),
      setup: { input: { localGates } },
    });
    expect(failed.result).toMatchObject({ kind: 'follow-up', gate: 'clean-room' });
    expect(whyOf(failed.result)).toContain('found 12 shared lines');
    expect(gateNamesOf(failed.made)).toStrictEqual([]);
  });

  it('[GEX-08] a failed clean room with no count of shared lines, or with a count of 0, runs on this machine (exceptional)', async () => {
    for (const log of ['clean-room check skipped', 'clean-room: 0 shared lines', '- core:lint']) {
      const found = await remoteGate({
        answer: () => ({ ...PASS, code: 1, log }),
        setup: { input: { localGates: ['clean-tree', 'has-commits', 'clean-room'] } },
      });
      expect(found.result.kind).toBe('pass');
      expect(gateNamesOf(found.made)).toStrictEqual(['clean-room']);
      expect(found.events[0]?.detail).toMatchObject({ why: 'the log has no clean-room verdict' });
    }
  });
});
