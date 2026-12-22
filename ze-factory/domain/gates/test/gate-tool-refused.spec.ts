import { describe, expect, it } from '@rstest/core';
import { CLEAN_ROOM, gate } from './support/gate-bench.ts';

const REFUSAL = 'unknown option: --size';

function refused(text: string, code = 1): Parameters<typeof gate>[0] {
  return { rules: [{ match: ['node', 'clean-room'], output: { code, stdout: text } }] };
}

describe('a gate tool that refuses the command line of the runner: unit tests generated from this BDD description: Given a gate whose tool lives in the worktree, When the tool exits with a usage error such as unknown option, Then the follow-up is marked as a refusal of the tool and names the true remedy, a failure with another text is no refusal, and the same text in the output of a passed gate is no refusal either', () => {
  it('[GTR-01] the clean room tool that does not know --size gives a follow-up that is marked as a refusal and tells to merge origin/main (valid)', async () => {
    const { result } = await gate(refused(REFUSAL));
    expect(result).toMatchObject({
      kind: 'follow-up',
      gate: 'clean-room',
      toolRefused: true,
      why: 'the tool of the gate clean-room refused the command line of the agent-director (unknown option: --size): the tool of your branch is older than the tool of main, so merge origin/main into your branch',
    });
  });

  it('[GTR-02] the vocabulary gate and the red-scope gate mark a usage error in the same way, also when the text is in stderr (valid)', async () => {
    const vocabulary = await gate({
      rules: [
        {
          match: ['pnpm', 'nx', 'run-many'],
          output: { code: 1, stdout: 'NX   Unknown argument: --size' },
        },
      ],
    });
    expect(vocabulary.result).toMatchObject({
      kind: 'follow-up',
      gate: 'vocabulary',
      toolRefused: true,
    });
    const scope = await gate({
      input: { state: 'red' },
      rules: [
        {
          match: ['node', '--conditions=@better-effect/source'],
          output: { code: 2, stderr: 'unknown option: --head' },
        },
      ],
    });
    expect(scope.result).toMatchObject({ kind: 'follow-up', gate: 'red-scope', toolRefused: true });
  });

  it('[GTR-03] a failure with another text keeps the old follow-up and has no refusal mark (invalid)', async () => {
    const { result } = await gate(refused('clean-room: 12 shared lines'));
    expect(result).toMatchObject({
      kind: 'follow-up',
      gate: 'clean-room',
      why: 'the clean room check did not print 0 shared lines',
    });
    expect(result).not.toHaveProperty('toolRefused');
  });

  it('[GTR-04] a gate that passed is no refusal although its output holds the words, and a refusal with exit code 0 still fails by the old rule (exceptional)', async () => {
    const passed = await gate(refused(`${CLEAN_ROOM}\nsee: ${REFUSAL}`, 0));
    expect(passed.result.kind).toBe('pass');
    const silent = await gate(refused(REFUSAL, 0));
    expect(silent.result).toMatchObject({ kind: 'follow-up', gate: 'clean-room' });
    expect(silent.result).not.toHaveProperty('toolRefused');
  });
});
