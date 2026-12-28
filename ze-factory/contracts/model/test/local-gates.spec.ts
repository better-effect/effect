import { describe, expect, it } from '@rstest/core';
import { LOCAL_GATE_NAMES, localGatesProblem } from '../src/local-gates.ts';

describe('the names of the local gates: unit tests generated from this BDD description: Given a list of gate names for a stage, When the list is checked, Then a list of known names that holds clean-tree and has-commits has no problem (LGM-01), an unknown name or a name of the other stage is a problem (LGM-02), a list with no clean-tree or no has-commits is a problem (LGM-03), a red list that swaps the preflight for red-proof has no problem (LGM-04), and a red list with neither the preflight nor red-proof is a problem, while a green list needs neither (LGM-05), and main-merge and closed-folders are gates of both stages (LGM-06)', () => {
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
    expect(localGatesProblem('red', ['clean-tree', 'has-commits', 'lint-types'])).toBe(
      'red has no gate lint-types',
    );
  });

  it('[LGM-03] a list with no clean-tree or no has-commits, and an empty list, are problems (exceptional)', () => {
    expect(localGatesProblem('green', ['has-commits'])).toBe('green must keep the gate clean-tree');
    expect(localGatesProblem('green', ['clean-tree'])).toBe('green must keep the gate has-commits');
    expect(localGatesProblem('red', [])).toBe('red must keep the gate clean-tree');
  });

  it('[LGM-04] a red list that holds red-proof in place of the preflight has no problem, and red-proof is a red gate only (valid)', () => {
    const swapped = LOCAL_GATE_NAMES.red.filter((name) => name !== 'preflight');
    expect(swapped).toContain('red-proof');
    expect(localGatesProblem('red', swapped)).toBeUndefined();
    expect(localGatesProblem('green', ['clean-tree', 'has-commits', 'red-proof'])).toBe(
      'green has no gate red-proof',
    );
  });

  it('[LGM-05] a red list with neither the preflight nor red-proof is refused, and a green list with neither is no problem (invalid)', () => {
    const bare = LOCAL_GATE_NAMES.red.filter(
      (name) => name !== 'preflight' && name !== 'red-proof',
    );
    expect(localGatesProblem('red', bare)).toBe('red must keep the gate preflight or red-proof');
    expect(localGatesProblem('red', ['clean-tree', 'has-commits'])).toBe(
      'red must keep the gate preflight or red-proof',
    );
    expect(localGatesProblem('green', ['clean-tree', 'has-commits'])).toBeUndefined();
  });

  it('[LGM-06] main-merge and closed-folders are known names of red and of green, each once (valid)', () => {
    for (const stage of ['red', 'green'] as const) {
      const base = ['clean-tree', 'has-commits', 'red-proof'].slice(0, stage === 'red' ? 3 : 2);
      expect(localGatesProblem(stage, [...base, 'main-merge', 'closed-folders'])).toBeUndefined();
      expect(new Set(LOCAL_GATE_NAMES[stage]).size).toBe(LOCAL_GATE_NAMES[stage].length);
    }
  });
});
