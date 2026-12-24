import { describe, expect, it } from '@rstest/core';
import { DEFAULT_PLAN_BASE } from '@better-effect/zf-model';
import { SAMPLE_MAIN_CLONE, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { GATE_HANG_MS } from '../src/gate-run.ts';
import { CLEAN_ROOM, GOOD_PREFLIGHT, gate } from './support/gate-bench.ts';
import { AFFECTED_FILE, rerunRule, slowLog } from './support/gate-logs.ts';

const RED = {
  state: 'red',
  pull: { number: 7, branch: 'issue-3570', body: 'Closes #3570' },
} as const;
const SCOPE = ['node', '--conditions=@better-effect/source'];
const CLEAN_ROOM_TOOL = `${SAMPLE_MAIN_CLONE}/packages/tools/clean-room/src/main.ts`;
const COMMANDS = {
  redScope: ['node', '--conditions=@better-effect/source', 'red-scope.ts'],
  cleanRoom: ['node', '{mainClone}/packages/tools/clean-room/src/main.ts', 'packages'],
  cacheFolder: '.nx/cache',
  preflight: ['pnpm', 'preflight'],
  planBase: DEFAULT_PLAN_BASE,
  frozenPaths: [],
};

describe('a failure of the gate tool is a fault of the runner: unit tests generated from this BDD description: Given a gate whose tool crashes, is missing, prints no verdict line or ends by its limit, When the gate runs, Then the run ends with gate-tool-fault and the model gets no follow-up, a failure that the tool names in its own verdict line stays a follow-up, and an Nx error with no failed task that names a file of the branch is a follow-up (GTF-12)', () => {
  it('[GTF-01] a missing main-clone tool word ends the gates before the command runs (invalid)', async () => {
    const { result, s } = await gate({
      input: { commands: COMMANDS },
      absent: [CLEAN_ROOM_TOOL],
    });
    expect(result).toStrictEqual({
      kind: 'failed',
      cause: `gate-tool-fault: clean-room: the main clone has no ${CLEAN_ROOM_TOOL}; install the main clone`,
    });
    expect(s.exec.calls).toStrictEqual([]);
  });

  it('[GTF-02] a red scope that exits 1 with no verdict line, for example a lost network, is a runner fault; one with files outside the scope is a follow-up (valid, invalid)', async () => {
    const lost = await gate({
      input: RED,
      rules: [{ match: SCOPE, output: { code: 1, stderr: 'fatal: unable to access the network' } }],
    });
    expect(lost.result).toStrictEqual({
      kind: 'failed',
      cause:
        'gate-tool-fault: red-scope: exited with 1 and printed no verdict line; last lines: fatal: unable to access the network',
    });
    const outside = await gate({
      input: RED,
      rules: [
        {
          match: SCOPE,
          output: {
            code: 1,
            stdout: 'RED scope (Q42, Q43): files outside RED scope since abc1234:\na.ts',
          },
        },
      ],
    });
    expect(outside.result).toMatchObject({ kind: 'follow-up', gate: 'red-scope' });
    const stub = await gate({
      input: RED,
      rules: [
        {
          match: SCOPE,
          output: { code: 1, stdout: 'red-scope: a.ts:3 holds logic in a RED stub.' },
        },
      ],
    });
    expect(stub.result).toMatchObject({ kind: 'follow-up', gate: 'red-scope' });
  });

  it('[GTF-03] a timeout and a failed start of the exec are runner faults that name the reason (exceptional)', async () => {
    const timeout = await gate({ rules: [{ match: ['node', 'clean-room'], error: 'timeout' }] });
    expect(timeout.result).toStrictEqual({
      kind: 'failed',
      cause:
        'gate-tool-fault: clean-room: ran longer than its limit or hung (fake exec timeout: node)',
    });
    const failed = await gate({ rules: [{ match: ['node', 'clean-room'], error: 'failed' }] });
    expect(failed.result).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: clean-room: fake exec failed: node',
    });
  });

  it('[GTF-04] a vocabulary run that exits 1 with Failed tasks is a follow-up; with no Nx task line it is a runner fault (valid, exceptional)', async () => {
    const task = await gate({
      rules: [
        {
          match: ['pnpm', 'nx', 'run-many', '-t', 'vocabulary'],
          output: { code: 1, stdout: 'Failed tasks:\n- tools:vocabulary' },
        },
      ],
    });
    expect(task.result).toMatchObject({ kind: 'follow-up', gate: 'vocabulary' });
    const nx = await gate({
      rules: [
        {
          match: ['pnpm', 'nx', 'run-many', '-t', 'vocabulary'],
          output: { code: 1, stderr: 'ERR_PNPM_NO_SCRIPT' },
        },
      ],
    });
    expect(nx.result).toStrictEqual({
      kind: 'failed',
      cause:
        'gate-tool-fault: vocabulary: exited with 1 and printed no verdict line; last lines: ERR_PNPM_NO_SCRIPT',
    });
  });

  it('[GTF-12] an Nx error with no failed task that names a file of the branch is a follow-up with the line, and one that names no file of the branch stays a runner fault (invalid, exceptional)', async () => {
    const out = [
      ' NX   Failed to process project graph.',
      '',
      'Could not read ze-factory/domain/x/project.json: Unexpected token } in JSON at position 41',
    ].join('\n');
    const rules = [
      {
        match: ['pnpm', 'nx', 'run-many', '-t', 'vocabulary'],
        output: { code: 1, stdout: out },
      },
    ];
    const own = await gate({ rules, git: { diff: 'ze-factory/domain/x/project.json\n' } });
    expect(own.result).toMatchObject({ kind: 'follow-up', gate: 'vocabulary' });
    const found = own.result.kind === 'follow-up' ? own.result.findings : [];
    expect(found.map((one) => one.what)).toStrictEqual([
      'vocabulary exited with 1; Nx says: NX   Failed to process project graph.; Could not read ze-factory/domain/x/project.json: Unexpected token } in JSON at position 41',
    ]);
    const foreign = await gate({ rules, git: { diff: 'ze-factory/domain/y/a.ts\n' } });
    expect(foreign.result.kind).toBe('failed');
    expect(foreign.result.kind === 'failed' ? foreign.result.cause : '').toContain(
      'gate-tool-fault: vocabulary:',
    );
  });

  it('[GTF-08] a clean room that exits 3 after it printed 0 shared lines is a runner fault, and the count above 0 is a follow-up with the count (exceptional, invalid)', async () => {
    const odd = await gate({
      rules: [{ match: ['node', 'clean-room'], output: { code: 3, stdout: CLEAN_ROOM } }],
    });
    expect(odd.result).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: clean-room: exited with 3 after it printed 0 shared lines',
    });
    const shared = await gate({
      rules: [
        {
          match: ['node', 'clean-room'],
          output: { code: 1, stdout: 'clean-room: 4 shared lines' },
        },
      ],
    });
    expect(shared.result).toMatchObject({
      kind: 'follow-up',
      gate: 'clean-room',
      findings: [
        {
          what: 'the clean room check found 4 shared lines',
          logs: [`${SAMPLE_RUN_DIR}/logs/gate-1-clean-room.log`],
          exit: undefined,
        },
      ],
    });
  });

  it('[GTF-06] every gate command asks the exec for the hang check of 5 minutes (valid)', async () => {
    const stdout = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');
    const { s } = await gate({
      input: RED,
      rules: [
        rerunRule(['test/slow.spec.ts']),
        { match: ['pnpm', 'preflight'], output: { stdout } },
      ],
      files: { [AFFECTED_FILE]: slowLog() },
    });
    expect(s.exec.calls.length).toBeGreaterThan(5);
    expect(s.exec.calls.map((call) => call.hang)).toStrictEqual(
      s.exec.calls.map(() => ({ checkMs: GATE_HANG_MS })),
    );
    expect(GATE_HANG_MS).toBe(300_000);
  });

  it('[GTF-07] an exec that ends with a hung timeout is a runner fault that says hung (exceptional)', async () => {
    const { result } = await gate({
      rules: [{ match: ['pnpm', 'preflight'], error: 'timeout' }],
    });
    expect(result).toStrictEqual({
      kind: 'failed',
      cause:
        'gate-tool-fault: preflight: ran longer than its limit or hung (fake exec timeout: pnpm)',
    });
  });
});
