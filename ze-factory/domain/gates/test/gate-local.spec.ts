import { describe, expect, it } from '@rstest/core';
import { gatesFor, gatesLeftOut, gatesOf } from '../src/gate-parse.ts';
import { gate, gateNamesOf } from './support/gate-bench.ts';

const GREEN_LOCAL = [
  'clean-tree',
  'has-commits',
  'remote-moved',
  'main-merge',
  'frozen-paths',
  'clean-room',
  'vocabulary',
  'lint-types',
];
const RED = {
  state: 'red',
  pull: { number: 7, branch: 'issue-3570', body: 'Closes #3570' },
} as const;

describe('the local gates of a stage: unit tests generated from this BDD description: Given an optional list of local gate names, When the runner picks the gates of a stage, Then no list gives every gate of the stage in its order (LGT-01), a list keeps the gates that it names in the order of the stage and not the order of the list (LGT-02), a green run with the preflight left out runs the other gates and passes with no preflight command (LGT-03), a red run with the same list for green still runs its preflight (LGT-04), and a name that the stage does not have is ignored (LGT-05)', () => {
  it('[LGT-01] no list gives all the gates of red and of green, and nothing is left out (exceptional)', () => {
    expect(gatesFor('green', undefined)).toStrictEqual(gatesOf('green'));
    expect(gatesFor('red', undefined)).toStrictEqual(gatesOf('red'));
    expect(gatesLeftOut('green', undefined)).toStrictEqual([]);
  });

  it('[LGT-02] a list keeps the order of the stage, and the gates that it lacks are the ones left out (valid)', () => {
    const shuffled = GREEN_LOCAL.toReversed();
    expect(gatesFor('green', shuffled)).toStrictEqual(GREEN_LOCAL);
    expect(gatesLeftOut('green', shuffled)).toStrictEqual(['preflight']);
  });

  it('[LGT-03] a green run with the preflight left out runs the cheap gates, runs no preflight command and passes (valid)', async () => {
    const left = await gate({ input: { localGates: GREEN_LOCAL } });
    expect(left.result.kind).toBe('pass');
    expect(gateNamesOf(left.s)).toStrictEqual(['clean-room', 'vocabulary']);
    expect(left.s.exec.calls.some((call) => call.args[0] === 'preflight')).toBe(false);
  });

  it('[LGT-04] a red run keeps its preflight when the list is the list of green, because the red list has the preflight (valid)', async () => {
    const red = await gate({ input: { ...RED, localGates: gatesOf('red') } });
    expect(red.result.kind).toBe('pass');
    expect(gateNamesOf(red.s)).toContain('preflight');
  });

  it('[LGT-05] a name that the stage does not have is ignored and a list of only such names runs no gate (exceptional)', async () => {
    expect(gatesFor('green', ['red-scope', 'nope'])).toStrictEqual([]);
    const none = await gate({ input: { localGates: ['red-scope'] } });
    expect(none.result.kind).toBe('pass');
    expect(none.s.exec.calls).toStrictEqual([]);
  });
});
