import { describe, expect, it } from '@rstest/core';
import {
  FAULTS_OFF,
  hostFaultText,
  infraCauseOf,
  infraWhyOf,
  isHostFault,
  isInfraCause,
  isLimitCause,
  isLockFault,
  runEndClassOf,
  traceClassOf,
} from '../src/index.ts';

const TIMEOUT =
  'git -c core.hooksPath=/dev/null --no-replace-objects --git-dir=/r/.git rev-list --count origin/main..abc: timed out: git: no end after 60000 ms';
const LOCK = "fatal: Unable to create '/r/.git/index.lock': File exists.";

describe('host faults: unit tests generated from this BDD description: Given the text of a failed call, When it is classed, Then a git timeout, a lock, a lack of processes or files and a 5xx are passing faults of the host (HFT-01), a full disk, a refused ref, the time limit of a gate and plain test output are not (HFT-02), only a lock is safe to try again for a write (HFT-03), the cause gets one prefix and loses the config flags of git (HFT-04), and a stopped run with that cause is of the environment and not of a person or a model (HFT-05), and a gate that GitHub refused for its limit is known by its cause (HFT-10)', () => {
  it('[HFT-01] a git timeout, a lock, a fork failure and a 5xx are faults of the host (valid)', () => {
    for (const text of [
      TIMEOUT,
      LOCK,
      'fatal: cannot lock ref refs/heads/x',
      'spawn git EAGAIN',
      'error: cannot fork() for rev-list: Resource temporarily unavailable',
      'spawn EMFILE: too many open files',
      'gh: HTTP 502',
      'The requested URL returned error: 503',
    ]) {
      expect(isHostFault(text)).toBe(true);
    }
  });

  it('[HFT-02] a full disk, a wrong ref, a gate over its limit and plain output are none (invalid)', () => {
    for (const text of [
      "fatal: Unable to create '/r/.git/index.lock': No space left on device",
      'ENOSPC: write, EMFILE',
      'fatal: bad revision',
      'preflight ran longer than its limit or hung',
      'the test timed out after 5000 ms',
      '',
    ]) {
      expect(isHostFault(text)).toBe(false);
    }
  });

  it('[HFT-03] only a held lock is a lock fault, and never on a full disk (valid, invalid)', () => {
    expect(isLockFault(LOCK)).toBe(true);
    expect(isLockFault(TIMEOUT)).toBe(false);
    expect(isLockFault(`${LOCK} No space left on device`)).toBe(false);
  });

  it('[HFT-04] the cause has the prefix once, is bounded and drops the config flags (exceptional)', () => {
    const cause = infraCauseOf(TIMEOUT);
    expect(cause).toBe(
      'infra-fault: git rev-list --count origin/main..abc: timed out: git: no end after 60000 ms',
    );
    expect(infraCauseOf(cause)).toBe(cause);
    expect(hostFaultText('x'.repeat(900))).toHaveLength(300);
    expect(infraWhyOf(undefined)).toBeUndefined();
    expect(infraWhyOf('gate-failed: preflight')).toBeUndefined();
    expect(infraWhyOf('gate-remote-unreachable: main-merge: x')).toBe(
      'gate-remote-unreachable: main-merge: x',
    );
    expect(FAULTS_OFF.requeues).toBe(0);
  });

  it('[HFT-05] a stopped run with the cause is of the environment, another stopped run is of a person (valid, invalid)', () => {
    const cause = infraCauseOf(TIMEOUT);
    expect(isInfraCause(cause)).toBe(true);
    expect(isInfraCause(undefined)).toBe(false);
    expect(runEndClassOf('stopped', cause)).toBe('environment');
    expect(runEndClassOf('stopped', 'stopped-by-a-person')).toBe('person');
    expect(traceClassOf('stopped', cause)).toBe('environment');
    expect(traceClassOf('failed', cause)).toBe('environment');
    expect(traceClassOf('stopped', 'stopped-by-a-person')).toBe('stopped-by-person');
  });

  it('[HFT-10] only a tool fault of a gate with a 403, a 429 or the words of a limit is a limit cause (valid, invalid, exceptional)', () => {
    for (const text of ['GET x: HTTP 403', 'GET x: HTTP 429', 'API rate limit exceeded']) {
      expect(isLimitCause(`gate-tool-fault: red-scope: ${text}`)).toBe(true);
    }
    for (const cause of ['gate-tool-fault: red-scope: HTTP 404', 'gate-failed: HTTP 403', '']) {
      expect(isLimitCause(cause)).toBe(false);
    }
    expect(isLimitCause(undefined)).toBe(false);
  });
});
