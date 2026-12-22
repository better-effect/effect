import { describe, expect, it } from '@rstest/core';
import { SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { gatesOf } from '../src/gate-parse.ts';
import { GOOD_PREFLIGHT, gate, gateNamesOf } from './support/gate-bench.ts';
import { AFFECTED_FILE, slowLog } from './support/gate-logs.ts';

const RED = {
  state: 'red',
  pull: { number: 7, branch: 'issue-3570', body: 'Closes #3570' },
} as const;

describe('gate order: unit tests generated from this BDD description: Given the gates of a red or a green run, When the runner runs them, Then the cheap gates run first and the preflight runs after them, each command names its gate so that the queue can tell a long gate from a short one, a failed cheap gate stops the run before any preflight command, the changed-lint gate has its own name and log, and the follow-up of each gate keeps its shape', () => {
  it('[GAT-30] a cheap gate that fails stops the run before any preflight command starts: the red scope in a red run, the clean room and the vocabulary in a green run (valid)', async () => {
    const red = await gate({
      input: RED,
      rules: [
        {
          match: ['node', '--conditions=@better-effect/source'],
          output: {
            code: 1,
            stdout: 'RED scope (Q42, Q43): files outside RED scope since abcdef1:\na.ts',
          },
        },
      ],
    });
    expect(red.result).toMatchObject({ kind: 'follow-up', gate: 'red-scope' });
    expect(red.s.exec.calls.map((call) => call.command)).not.toContain('pnpm');
    const room = await gate({
      rules: [{ match: ['node', 'clean-room'], output: { stdout: 'clean-room: 3 shared lines' } }],
    });
    expect(room.result).toMatchObject({ kind: 'follow-up', gate: 'clean-room' });
    expect(room.s.exec.calls.map((call) => call.command)).not.toContain('pnpm');
    const vocabulary = await gate({
      rules: [
        {
          match: ['pnpm', 'nx', 'run-many', '-t', 'vocabulary'],
          output: {
            code: 1,
            stdout: ' NX   Running target vocabulary failed\nFailed tasks:\n- tools:vocabulary',
          },
        },
      ],
    });
    expect(vocabulary.result).toMatchObject({ kind: 'follow-up', gate: 'vocabulary' });
    for (const failed of [vocabulary]) {
      expect(failed.s.exec.calls.some((call) => call.args[0] === 'preflight')).toBe(false);
    }
  });

  it('[GAT-31] a red run runs the red scope, the clean room, the vocabulary, the preflight and the lint of the types in this order, and a green run runs three of them (valid)', async () => {
    const red = await gate({ input: RED });
    expect(red.result.kind).toBe('pass');
    expect(gateNamesOf(red.s)).toStrictEqual([
      'red-scope',
      'clean-room',
      'vocabulary',
      'preflight',
      'red-lint-types',
    ]);
    const green = await gate();
    expect(green.result.kind).toBe('pass');
    expect(gateNamesOf(green.s)).toStrictEqual(['clean-room', 'vocabulary', 'preflight']);
  });

  it('[GAT-31B] the list of the gates names the same order for both states, and the git gates come first (valid)', () => {
    expect(gatesOf('red')).toStrictEqual([
      'clean-tree',
      'has-commits',
      'remote-moved',
      'red-scope',
      'clean-room',
      'vocabulary',
      'preflight',
      'red-lint-types',
    ]);
    expect(gatesOf('green')).toStrictEqual([
      'clean-tree',
      'has-commits',
      'remote-moved',
      'clean-room',
      'vocabulary',
      'preflight',
    ]);
  });

  it('[GAT-34] the preflight that fails in a group after the cheap gates passed names the group and keeps the text shape (invalid)', async () => {
    const stdout = GOOD_PREFLIGHT.replace('no-stubs  4.0s  ok', 'no-stubs  4.0s  FAIL');
    const { result } = await gate({
      rules: [{ match: ['pnpm', 'preflight'], output: { stdout } }],
    });
    expect(result).toStrictEqual({
      kind: 'follow-up',
      gate: 'preflight',
      why: 'the group no-stubs failed',
      logs: [`${SAMPLE_RUN_DIR}/logs/gate-1-preflight.log`],
    });
  });

  it('[GAT-35] each command of a gate says by a flag whether it is heavy: the clean room, the vocabulary, the preflight and the lint of the types are heavy, and the git rev-list and the red scope are not (valid)', async () => {
    const red = await gate({
      input: RED,
      git: { remote: { 'issue-3570': 'c'.repeat(40) } },
      rules: [{ match: ['git', 'rev-list'], output: { stdout: '' } }],
    });
    expect(red.result.kind).toBe('pass');
    const flags = red.s.exec.calls.map((call) => [
      /gate-\d+-(.+)\.log$/u.exec(call.logFile ?? '')?.[1],
      call.heavy,
    ]);
    expect(flags).toStrictEqual([
      ['remote-moved', false],
      ['red-scope', false],
      ['clean-room', true],
      ['vocabulary', true],
      ['preflight', true],
      ['red-lint-types', true],
    ]);
  });

  it('[GAT-36] the rerun of a spec file that timed out is heavy, and no gate command leaves the flag unset (valid)', async () => {
    const stdout = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');
    const { s } = await gate({
      rules: [
        { match: ['node', '/work/effect/node_modules/@rstest/core/bin/rstest.js'] },
        { match: ['pnpm', 'preflight'], output: { stdout } },
      ],
      files: { [AFFECTED_FILE]: slowLog() },
    });
    const rerun = s.exec.calls.find((call) => call.args.some((arg) => arg.includes('/@rstest/')));
    expect(rerun?.heavy).toBe(true);
    expect(s.exec.calls.filter((call) => call.heavy === undefined)).toStrictEqual([]);
  });
  it('[GAT-37] each command of a gate carries the name of its gate, and the rerun of the specs that timed out carries the name preflight (valid)', async () => {
    const red = await gate({
      input: RED,
      git: { remote: { 'issue-3570': 'c'.repeat(40) } },
      rules: [{ match: ['git', 'rev-list'], output: { stdout: '' } }],
    });
    const names = red.s.exec.calls
      .filter((call) => call.heavy === true)
      .map((call) => [/gate-\d+-(.+)\.log$/u.exec(call.logFile ?? '')?.[1], call.gate]);
    expect(names).toStrictEqual([
      ['clean-room', 'clean-room'],
      ['vocabulary', 'vocabulary'],
      ['preflight', 'preflight'],
      ['red-lint-types', 'red-lint-types'],
    ]);
    const stdout = GOOD_PREFLIGHT.replace('affected  2.0s  ok', 'affected  2.0s  FAIL');
    const { s } = await gate({
      rules: [
        { match: ['node', '/work/effect/node_modules/@rstest/core/bin/rstest.js'] },
        { match: ['pnpm', 'preflight'], output: { stdout } },
      ],
      files: { [AFFECTED_FILE]: slowLog() },
    });
    const rerun = s.exec.calls.find((call) => call.args.some((arg) => arg.includes('/@rstest/')));
    expect(rerun?.gate).toBe('preflight');
  });
});
