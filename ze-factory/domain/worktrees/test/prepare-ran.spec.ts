import { describe, expect, it } from '@rstest/core';
import type { Ran } from '@better-effect/zf-ports';
import { graphFailed, passedRan, projectAbsent, retryable, timedOut } from '../src/prepare-ran.ts';

function ranOf(code: number, stdout = '', stderr = ''): Ran {
  return { kind: 'ran', output: { code, stdout, stderr } };
}
function errorOf(text: string): Ran {
  return { kind: 'error', text };
}

describe('prepare-ran: unit tests generated from this BDD description: Given the result of one prepare command, When the runner decides what to do next, Then a pass is a pass, a time limit is a time limit, a failure that prints a transient text or ends by a signal or never ran is tried again, a failure that prints a compile error or nothing is not tried again, and an nx graph error or a missing project is read only from an Nx line (ADPN-06)', () => {
  it('[ADPN-01] a result with exit 0 passes and is never tried again (valid)', () => {
    expect(passedRan(ranOf(0))).toBe(true);
    expect(passedRan(ranOf(1))).toBe(false);
    expect(passedRan(errorOf('x'))).toBe(false);
  });

  it('[ADPN-02] a text that ends with no end after n ms is a time limit and nothing else is (valid)', () => {
    expect(timedOut(errorOf('pnpm: no end after 1200 ms'))).toBe(true);
    expect(timedOut(errorOf('spawn pnpm ENOENT'))).toBe(false);
    expect(timedOut(ranOf(1, 'no end after 5 ms'))).toBe(false);
  });

  it('[ADPN-03] every transient text and an exit by a signal give a retry (valid)', () => {
    for (const text of [
      'read ECONNRESET',
      'ETIMEDOUT',
      'EBUSY: resource busy',
      'ERR_PNPM_FETCH_404',
      'Could not resolve host: github.com',
    ]) {
      expect([text, retryable(ranOf(1, '', text))]).toStrictEqual([text, true]);
    }
    expect(retryable(ranOf(137))).toBe(true);
    expect(retryable(ranOf(-1))).toBe(true);
    expect(retryable(errorOf('spawn failed'))).toBe(true);
  });

  it('[ADPN-04] a compile error, an empty output and a word that only holds a transient name are no retry (invalid)', () => {
    expect(retryable(ranOf(1, "error TS2322: Type 'string' is not assignable"))).toBe(false);
    expect(retryable(ranOf(1))).toBe(false);
    expect(retryable(ranOf(2, 'ERR_PNPM_NO_MATCHING_VERSION'))).toBe(false);
    expect(retryable(ranOf(1, 'XECONNRESETX'))).toBe(false);
  });

  it('[ADPN-05] a graph error of the build tool is a retry, and only on a failed run (exceptional)', () => {
    expect(retryable(ranOf(1, 'Failed to process the project graph'))).toBe(true);
    expect(graphFailed(ranOf(0, 'Failed to process the project graph'))).toBe(false);
    expect(graphFailed(errorOf('x'))).toBe(false);
  });

  it('[ADPN-06] a missing project counts only on an Nx line and only for the named project (valid)', () => {
    const line = ranOf(1, " NX   Cannot find project 'website'");
    expect(projectAbsent('website', line)).toBe(true);
    expect(projectAbsent('docs', line)).toBe(false);
    expect(projectAbsent(undefined, line)).toBe(false);
    expect(projectAbsent('website', ranOf(1, "tsc: Cannot find project 'website'"))).toBe(false);
    expect(graphFailed(line)).toBe(true);
  });
});
