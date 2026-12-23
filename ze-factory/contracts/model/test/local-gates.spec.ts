import { describe, expect, it } from '@rstest/core';
import { LOCAL_GATE_NAMES, localGatesProblem } from '../src/local-gates.ts';

describe('the names of the local gates: unit tests generated from this BDD description: Given a list of gate names for a stage, When the list is checked, Then a list of known names that holds clean-tree and has-commits has no problem (LGM-01), an unknown name or a name of the other stage is a problem (LGM-02), and a list with no clean-tree or no has-commits is a problem (LGM-03)', () => {
  it('[LGM-01] the full list of each stage and a list that leaves the preflight out have no problem (valid)', () => {
    expect(localGatesProblem('red', LOCAL_GATE_NAMES.red)).toBeUndefined();
    expect(localGatesProblem('green', LOCAL_GATE_NAMES.green)).toBeUndefined();
    const short = LOCAL_GATE_NAMES.green.filter((name) => name !== 'preflight');
    expect(localGatesProblem('green', short)).toBeUndefined();
  });

  it('[LGM-02] an unknown gate and a gate of the other stage are named as the problem (invalid)', () => {
    expect(localGatesProblem('green', ['clean-tree', 'has-commits', 'nope'])).toBe(
      'green has no gate nope',
    );
    expect(localGatesProblem('green', ['clean-tree', 'has-commits', 'red-scope'])).toBe(
      'green has no gate red-scope',
    );
  });

  it('[LGM-03] a list with no clean-tree or no has-commits, and an empty list, are problems (exceptional)', () => {
    expect(localGatesProblem('green', ['has-commits'])).toBe('green must keep the gate clean-tree');
    expect(localGatesProblem('green', ['clean-tree'])).toBe('green must keep the gate has-commits');
    expect(localGatesProblem('red', [])).toBe('red must keep the gate clean-tree');
  });
});
