import { describe, expect, it } from '@rstest/core';
import { runnerFaultCause } from '../src/gate-fault.ts';
import { gate } from './support/gate-bench.ts';

const REFUSED = 'git-config-refused: main-clone: credential.helper';
const URL_REFUSED = 'remote-refused-url: https://example.com/x.git';

describe('the runner fault in a gate: unit tests generated from this BDD description: Given a git call of a gate that the config check or the url check refuses, When the gate ends, Then the cause is a defect of the runner with the refusal word, so the director drains and counts no failure of the model (GRF-01, GRF-02), and a failure with no such word keeps its cause (GRF-03)', () => {
  it('[GRF-01] a refused config of the main clone in the fetch of the main-merge gate ends as defect with the message (invalid)', async () => {
    const made = await gate({
      input: { state: 'green' },
      tweak: (git) => {
        git.failNext('fetch', REFUSED, REFUSED);
        return git;
      },
    });
    expect(made.result).toStrictEqual({ kind: 'failed', cause: `defect: ${REFUSED}` });
  });

  it('[GRF-02] a refused url in the list of the remote branch ends as defect too, and the word is found in the middle of a cause (exceptional)', async () => {
    const made = await gate({
      tweak: (git) => {
        git.failNext('remoteHead', URL_REFUSED, URL_REFUSED);
        return git;
      },
    });
    expect(made.result).toStrictEqual({ kind: 'failed', cause: `defect: ${URL_REFUSED}` });
    expect(runnerFaultCause(`gate-tool-fault: x: git fetch: ${REFUSED}`)).toBe(
      `defect: ${REFUSED}`,
    );
  });

  it('[GRF-03] a cause with no refusal word is not changed (valid)', () => {
    expect(runnerFaultCause('gate-tool-fault: preflight: boom')).toBe(
      'gate-tool-fault: preflight: boom',
    );
    expect(runnerFaultCause('')).toBe('');
  });
});
