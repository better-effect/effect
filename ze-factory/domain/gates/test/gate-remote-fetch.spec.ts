import { describe, expect, it } from '@rstest/core';
import { transientText } from '../src/gate-remote-retry.ts';
import { gate, movedBy } from './support/gate-bench.ts';

function fetchArgs(made: Awaited<ReturnType<typeof gate>>): readonly (readonly unknown[])[] {
  return made.s.git.calls.filter((call) => call.method === 'fetch').map((call) => call.args);
}

describe('the fetches of the remote gates: unit tests generated from this BDD description: Given a GREEN round of the gates that check the remote branch and main, When the gates fetch, Then no fetch takes all branches of the remote, the gate remote-moved fetches only its branch and the gate main-merge fetches only main (GRN-01, GRN-02), main is fetched once in a round (GRN-03), a remote branch that moved fetches main once before it lists the commits of other people (GRN-04), and a ref lock error of a fetch counts as a network error that is tried again, while other git errors do not (GRN-05)', () => {
  it('[GRN-01] a round whose remote branch exists fetches that branch for remote-moved and then main for main-merge, and never all branches (valid)', async () => {
    const made = await gate({ input: { state: 'green' }, git: movedBy(0) });
    expect(made.result.kind).toBe('pass');
    expect(fetchArgs(made)).toStrictEqual([['issue-3570'], ['main']]);
  });

  it('[GRN-02] a round whose branch is not on the remote yet fetches only main (valid)', async () => {
    const made = await gate({ input: { state: 'green' } });
    expect(made.result.kind).toBe('pass');
    expect(fetchArgs(made)).toStrictEqual([['main']]);
  });

  it('[GRN-03] main is fetched once in a round, also when two gates need it (valid)', async () => {
    const made = await gate({ input: { state: 'green' }, git: movedBy(0) });
    expect(fetchArgs(made).filter((args) => args[0] === 'main')).toHaveLength(1);
  });

  it('[GRN-04] a remote branch that moved fetches main once before the commits of other people are listed (valid)', async () => {
    const made = await gate({ input: { state: 'green' }, git: movedBy(1) });
    expect(made.result).toMatchObject({ kind: 'follow-up', gate: 'remote-moved' });
    expect(fetchArgs(made)).toStrictEqual([['issue-3570'], ['main']]);
    const methods = made.s.git.calls.map((call) => call.method);
    expect(methods.lastIndexOf('fetch')).toBeLessThan(methods.indexOf('listCommits'));
  });

  it('[GRN-05] a ref lock error is a network error that is tried again, and permission and missing ref errors are not (valid, invalid, exceptional)', () => {
    expect(
      transientText("error: cannot lock ref 'refs/remotes/origin/main': is at a1 but expected b2"),
    ).toBe(true);
    expect(
      transientText(
        "fatal: Unable to create '/clone/.git/refs/remotes/origin/main.lock': File exists.",
      ),
    ).toBe(true);
    expect(transientText('fatal: permission denied (publickey)')).toBe(false);
    expect(transientText("fatal: couldn't find remote ref refs/heads/x")).toBe(false);
    expect(transientText('')).toBe(false);
  });
});
