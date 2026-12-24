import { describe, expect, it } from '@rstest/core';
import { DEFAULT_PLAN_BASE } from '@better-effect/zf-model';
import { SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import { GOOD_PREFLIGHT, WORKTREE, gate, whyOf } from './support/gate-bench.ts';

const TOOL = `${SAMPLE_MAIN_CLONE}/packages/tools/preflight/src/main.ts`;
const CONFIG = `${SAMPLE_MAIN_CLONE}/tools/config/preflight/preflight.json`;
const PINNED = [
  'node',
  '--conditions=@better-effect/source',
  '{mainClone}/packages/tools/preflight/src/main.ts',
  '--config',
  '{mainClone}/tools/config/preflight/preflight.json',
];
const COMMANDS = {
  redScope: ['node', '--conditions=@better-effect/source', 'red-scope.ts'],
  cleanRoom: ['node', 'clean-room', '{mainClone}'],
  cacheFolder: '.nx/cache',
  preflight: PINNED,
  planBase: DEFAULT_PLAN_BASE,
  frozenPaths: [],
};
const PINNED_RULE = {
  match: ['node', '--conditions=@better-effect/source', TOOL],
  output: { stdout: GOOD_PREFLIGHT },
};

describe('the preflight gate: unit tests generated from this BDD description: Given the preflight command of the config, When the gate runs it, Then it runs the tool and the config of the main clone with the worktree as its folder (GPF-01), every group line counts, also a group that the config adds (GPF-02), an exit code that no group line explains is a fault of the runner (GPF-03), a known group with no line is a fault of the runner (GPF-04), and the run of a PR gets its number in PR_NUMBER (GPF-05)', () => {
  it('[GPF-01] the preflight runs the tool and the config of the main clone with the worktree as its folder (valid)', async () => {
    const { result, s } = await gate({ input: { commands: COMMANDS }, rules: [PINNED_RULE] });
    expect(result.kind).toBe('pass');
    const call = s.exec.calls.find((entry) => entry.args.includes(TOOL));
    expect(call).toMatchObject({
      command: 'node',
      args: ['--conditions=@better-effect/source', TOOL, '--config', CONFIG],
      cwd: WORKTREE,
    });
  });

  it('[GPF-02] a group that the config adds counts: its FAIL fails the gate (invalid)', async () => {
    const stdout = `${GOOD_PREFLIGHT}\nsecurity  1.0s  FAIL\n--- security (.nx/preflight-logs/security.log) ---\ntail`;
    const { result } = await gate({
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }],
    });
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'preflight' });
    expect(whyOf(result)).toBe('the group security failed');
  });

  it('[GPF-03] an exit code not 0 with every group ok is a runner fault (exceptional)', async () => {
    const { result } = await gate({
      rules: [{ match: ['pnpm', 'preflight'], output: { code: 1, stdout: GOOD_PREFLIGHT } }],
    });
    expect(result).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: preflight: preflight exited with 1 but every group passed',
    });
  });

  it('[GPF-04] a known group with no line is a runner fault (exceptional)', async () => {
    const stdout = GOOD_PREFLIGHT.replace('repository  3.0s  ok\n', '');
    const { result } = await gate({
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }],
    });
    expect(result).toStrictEqual({
      kind: 'failed',
      cause: 'gate-tool-fault: preflight: the group repository printed no line',
    });
  });

  it('[GPF-05] the preflight gets PR_NUMBER when the run has a PR, and none without (valid)', async () => {
    const withPull = await gate({
      input: { pull: { number: 7, branch: 'issue-3570', body: 'Closes #3570' } },
    });
    expect(withPull.s.exec.calls.find((call) => call.args[0] === 'preflight')?.env).toMatchObject({
      PR_NUMBER: '7',
    });
    const without = await gate();
    const plain = without.s.exec.calls.find((call) => call.args[0] === 'preflight')?.env;
    expect(plain).not.toHaveProperty('PR_NUMBER');
    expect(typeof plain?.['PREFLIGHT_STATE']).toBe('string');
  });

  it('[GPF-06] a missing preflight tool or config in the main clone ends the gates before the run, and a usage line is a refusal (exceptional)', async () => {
    const missing = await gate({ input: { commands: COMMANDS }, absent: [CONFIG] });
    expect(missing.result).toStrictEqual({
      kind: 'failed',
      cause: `gate-tool-fault: preflight: the main clone has no ${CONFIG}; install the main clone`,
    });
    const refused = await gate({
      input: { commands: COMMANDS },
      rules: [
        {
          match: ['node', '--conditions=@better-effect/source', TOOL],
          output: { code: 2, stderr: 'preflight: usage: node main.ts --config <file>' },
        },
      ],
    });
    expect(refused.result).toStrictEqual({
      kind: 'failed',
      cause:
        'gate-tool-fault: preflight: refused the command line of the agent-director (preflight: usage: node main.ts --config <file>)',
    });
  });
});
