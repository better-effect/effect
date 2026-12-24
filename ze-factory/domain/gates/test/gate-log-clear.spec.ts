import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model';
import { SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { CLEAN_ROOM, GOOD_PREFLIGHT, gate, setup } from './support/gate-bench.ts';
import { runGates } from '../src/gates.ts';

const PREFLIGHT_LOG = `${SAMPLE_RUN_DIR}/logs/gate-1-preflight.log`;
const TWICE = `${GOOD_PREFLIGHT}\naffected  9.0s  FAIL`;

describe('the log of a gate run: unit tests generated from this BDD description: Given a gate that writes its command output into one log per round and gate, When the gate runs, Then the log is empty before the command starts (GLG-01), a log with two lines of one preflight group is a fault of the runner (GLG-02), a log that cannot be cleared ends the gates with a cause of the runner and runs no command (GLG-03), and the clean room verdict is the last count line of the log (GLG-05)', () => {
  it('[GLG-01] each gate run starts with an empty log, so a log of an earlier attempt of the same round never reaches the verdict (valid)', async () => {
    const made = setup();
    const cleared: string[] = [];
    const first = made.deps.clearLog;
    const deps = {
      ...made.deps,
      clearLog: (file: string) => {
        cleared.push(file);
        return first(file);
      },
    };
    const outcome = await run(runGates(deps, made.input));
    expect(outcome.kind).toBe('ok');
    expect(cleared).toStrictEqual([
      `${SAMPLE_RUN_DIR}/logs/gate-1-clean-room.log`,
      `${SAMPLE_RUN_DIR}/logs/gate-1-vocabulary.log`,
      PREFLIGHT_LOG,
    ]);
  });

  it('[GLG-02] a preflight log with two lines of one group is a fault of the runner (invalid)', async () => {
    const { result } = await gate({
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout: TWICE } }],
    });
    expect(result).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: preflight: the preflight log holds two lines of the group affected',
    });
  });

  it('[GLG-03] a log that cannot be cleared ends the gates with a cause of the runner and runs no command (exceptional)', async () => {
    const made = setup();
    const deps = {
      ...made.deps,
      clearLog: (file: string) => async () =>
        Promise.resolve(
          err(new StateError({ message: 'disk full', file, problems: ['disk full'] })),
        ),
    };
    const outcome = await run(runGates(deps, { ...made.input, state: 'green' }));
    expect(outcome).toStrictEqual(
      ok({
        kind: 'failed',
        cause: 'gate-tool-fault: clean-room: the gate log cannot be cleared: disk full',
      }),
    );
    expect(made.exec.calls).toStrictEqual([]);
  });

  it('[GLG-05] the clean room verdict is the last count line: a stale count above 0 before a count of 0 passes, and the reverse fails (exceptional)', async () => {
    const stale = await gate({
      rules: [
        {
          match: ['node', 'clean-room'],
          output: { stdout: `clean-room: 3 shared lines\n${CLEAN_ROOM}` },
        },
      ],
    });
    expect(stale.result.kind).toBe('pass');
    const later = await gate({
      rules: [
        {
          match: ['node', 'clean-room'],
          output: { stdout: `${CLEAN_ROOM}\nclean-room: 3 shared lines` },
        },
      ],
    });
    expect(later.result).toMatchObject({ kind: 'follow-up', gate: 'clean-room' });
  });
});
