import { describe, expect, it } from '@rstest/core';
import {
  DEFAULT_FROZEN_PATHS,
  DEFAULT_PLAN_BASE,
  DEFAULT_PREFLIGHT,
} from '@better-effect/zf-model';
import { ok, run } from '@better-effect/kernel';
import { SAMPLE_MAIN_CLONE, SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { CLEAN_ROOM, WORKTREE, gate } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';

const SCRIPT = `${SAMPLE_MAIN_CLONE}/packages/tools/clean-room/src/main.ts`;
const MAIN_COMMANDS = {
  redScope: ['node', '--conditions=@better-effect/source', 'red-scope.ts'],
  cleanRoom: [
    'node',
    '{mainClone}/packages/tools/clean-room/src/main.ts',
    '--size',
    '.jscpd.json',
    'packages',
  ],
  cacheFolder: '.nx/cache',
  preflight: DEFAULT_PREFLIGHT,
  planBase: DEFAULT_PLAN_BASE,
  frozenPaths: DEFAULT_FROZEN_PATHS,
} as const;
const REFUSAL_CAUSE =
  'gate-tool-fault: clean-room: refused the command line of the agent-director (CleanRoomUsageError: unknown option: --size)';

function cleanRoomSays(output: {
  readonly code?: number;
  readonly stdout?: string;
  readonly stderr?: string;
}): Setup {
  return {
    input: { commands: MAIN_COMMANDS },
    rules: [{ match: ['node', SCRIPT], output }],
  };
}

describe('the gate tools that the runner calls with its own options: unit tests generated from this BDD description: Given the clean-room gate and the red-scope gate, When the runner builds their command line, Then the tool code is the code of the main clone and the checked tree is the worktree (GTR-01), a usage error that the tool prints as its own line ends the run with a cause of the agent-director and gives the model no round, read from the gate log because the real exec keeps the text only there (GTR-02, GTR-03, GTR-06), and the same words in the middle of a line, beside the verdict line of the tool, in another gate or with exit code 0 are no refusal (GTR-04, GTR-05)', () => {
  it('[GTR-01] the clean room runs the script of the main clone in the folder of the worktree, so the old tool of a branch never reads the new command line (valid)', async () => {
    const made = await gate(cleanRoomSays({ stdout: CLEAN_ROOM }));
    expect(made.result.kind).toBe('pass');
    const call = made.s.exec.calls.find((entry) => entry.args.includes(SCRIPT));
    expect(call).toMatchObject({
      command: 'node',
      args: [SCRIPT, '--size', '.jscpd.json', 'packages'],
      cwd: WORKTREE,
    });
  });

  it('[GTR-02] a clean room that prints unknown option on its stderr ends the gates with a cause of the agent-director, not with a follow-up (valid)', async () => {
    const { result } = await gate(
      cleanRoomSays({ code: 2, stderr: 'CleanRoomUsageError: unknown option: --size\nusage text' }),
    );
    expect(result).toStrictEqual({ kind: 'failed', cause: REFUSAL_CAUSE });
  });

  it('[GTR-03] the other usage lines of the clean room and the usage line of the red-scope tool end the gates in the same way (valid)', async () => {
    const lines = [
      'CleanRoomUsageError: missing option: --upstream',
      'CleanRoomUsageError: missing value for --size',
      'CleanRoomUsageError: missing roots: name each folder to scan',
    ];
    for (const line of lines) {
      const { result } = await gate(cleanRoomSays({ code: 2, stderr: line }));
      expect(result).toStrictEqual({
        kind: 'failed',
        cause: `gate-tool-fault: clean-room: refused the command line of the agent-director (${line})`,
      });
    }
    const scope = await gate({
      input: { state: 'red' },
      rules: [
        {
          match: ['node', '--conditions=@better-effect/source'],
          output: {
            code: 1,
            stderr:
              'usage: node --conditions=@better-effect/source tools/scripts/check-red-scope.ts [<red-sha>]',
          },
        },
      ],
    });
    expect(scope.result).toStrictEqual({
      kind: 'failed',
      cause:
        'gate-tool-fault: red-scope: refused the command line of the agent-director (usage: node --conditions=@better-effect/source tools/scripts/check-red-scope.ts [<red-sha>])',
    });
  });

  it('[GTR-04] [regression] the same words in the middle of a line or in an indented line of nested output are no refusal, but a fault of the tool without a verdict line, and beside the verdict line of the tool they are a follow-up (invalid)', async () => {
    const faults = [
      { code: 2, stderr: 'error in task: CleanRoomUsageError: unknown option: --size' },
      { code: 2, stderr: '  CleanRoomUsageError: unknown option: --size' },
    ];
    for (const output of faults) {
      const { result } = await gate(cleanRoomSays(output));
      expect(result).toStrictEqual({
        kind: 'failed',
        cause: `gate-tool-fault: clean-room: exited with 2 and printed no verdict line; last lines: ${output.stderr.trim()}`,
      });
    }
    const { result } = await gate(
      cleanRoomSays({
        code: 2,
        stdout: 'clean-room: 3 shared lines',
        stderr: 'CleanRoomUsageError: unknown option: --size',
      }),
    );
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'clean-room' });
  });

  it('[GTR-05] [regression] a refusal line with exit code 0 and an unknown option in the output of another gate are no refusal (exceptional)', async () => {
    const zero = await gate(
      cleanRoomSays({ code: 0, stderr: 'CleanRoomUsageError: unknown option: --size' }),
    );
    expect(zero.result).toStrictEqual({
      kind: 'failed',
      cause:
        'gate-tool-fault: clean-room: exited with 0 and printed no verdict line; last lines: CleanRoomUsageError: unknown option: --size',
    });
    const other = await gate({
      rules: [
        {
          match: ['pnpm', 'nx', 'run-many'],
          output: {
            code: 1,
            stdout: 'Failed tasks:\n- tools:vocabulary',
            stderr: 'CleanRoomUsageError: unknown option: --size',
          },
        },
      ],
    });
    expect(other.result).toMatchObject({ kind: 'follow-up', gate: 'vocabulary' });
  });

  it('[GTR-06] [regression] the bench, like the real exec, returns an empty stderr and keeps the text only in the log file (valid)', async () => {
    const made = await gate(
      cleanRoomSays({ code: 2, stderr: 'CleanRoomUsageError: unknown option: --size' }),
    );
    const call = made.s.exec.calls.find((entry) => entry.args.includes(SCRIPT));
    expect(call?.logFile).toBe(`${SAMPLE_RUN_DIR}/logs/gate-1-clean-room.log`);
    const logged = await run(made.s.deps.readText(call?.logFile ?? ''));
    expect(logged).toStrictEqual(ok('CleanRoomUsageError: unknown option: --size'));
  });

  it('[GTR-07] a CleanRoomError line and the old bare usage line are no refusal', async () => {
    const lines = [
      'CleanRoomError: path not found: packages',
      'unknown option: --size',
      'missing option: --upstream',
      'missing value for --size',
      'missing roots: name each folder to scan',
    ];
    for (const line of lines) {
      const { result } = await gate(cleanRoomSays({ code: 2, stderr: line }));
      expect(result).toStrictEqual({
        kind: 'failed',
        cause: `gate-tool-fault: clean-room: exited with 2 and printed no verdict line; last lines: ${line}`,
      });
    }
  });
});
