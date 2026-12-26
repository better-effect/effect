import { describe, expect, it } from '@rstest/core';
import { SAMPLE_RUN_DIR } from '@better-effect/zf-testkit';
import { gate, storedGatesOf, whyOf, RUNNER } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';
import {
  GRAPH,
  GRAPH_FILE,
  assertion,
  loadError,
  reportOf,
  rerunRule,
} from './support/gate-logs.ts';

const SPEC = 'tools/test/a.spec.ts';
const INSIDE = 'test/a.spec.ts';
const MARKERS = `${SAMPLE_RUN_DIR}/inputs/markers.txt`;
const ISSUE = `${SAMPLE_RUN_DIR}/inputs/issue.md`;
const ACCEPTED = '2026-12-03T10:00:00Z dispute-accepted issue https://x/1 DISPUTE ACCEPTED round=1';
const VERDICT = '2026-12-04T10:00:00Z verdict-changes-requested pull https://x/2 VERDICT: x';
const UNREAD = 'RED scope (DL-423): the approved red-files list was not read: ';
const OUTSIDE = 'RED scope (Q42, Q43): files outside RED scope since abc:';
const HINT = 'A stub belongs in tools/scripts/*.ts';

function repair(how: 'pass' | 'fail', patch: Setup = {}): Setup {
  return {
    rules: [rerunRule([INSIDE], how)],
    git: { diff: `${SPEC}\n` },
    ...patch,
    files: { [GRAPH_FILE]: GRAPH, ...patch.files },
    input: {
      state: 'red',
      expectedRedFailures: true,
      localGates: ['clean-tree', 'has-commits', 'red-proof'],
      ...patch.input,
    },
  };
}

function scope(lines: readonly string[], issue: string | undefined): Setup {
  return {
    rules: [
      {
        match: ['node', '--conditions=@better-effect/source', 'red-scope.ts'],
        output: { code: 1, stdout: lines.join('\n') },
      },
    ],
    files: issue === undefined ? {} : { [ISSUE]: issue },
    input: { state: 'red', localGates: ['clean-tree', 'has-commits', 'red-scope'] },
  };
}

const LISTED = '<!-- red-files\ntools/project.json\n-->';

describe('a RED repair and a red-files list that was not read: unit tests generated from this BDD description: Given a RED run after an accepted dispute, When no case of its specs fails, Then red-proof takes it with a note and stores no pass (RPR-01, RPR-02), a later verdict or a spec that does not load is still a finding (RPR-03, RPR-04). Given the red-scope tool could not read the approved list, When the list that the order saved holds each file outside the scope, Then the gate passes with a note (RPR-05), and a file that is not in it, a stub with logic, no saved list and a plan that is not approved are still refused (RPR-06, RPR-07)', () => {
  it('[RPR-01] a repair of an accepted dispute of the markers passes with a note and stores no pass (valid)', async () => {
    const made = await gate(repair('pass', { files: { [MARKERS]: ACCEPTED }, runner: RUNNER }));
    expect(made.result).toMatchObject({ kind: 'pass' });
    expect(JSON.stringify(made.result)).toContain('the repair of an accepted dispute');
    expect(await storedGatesOf(made.s)).not.toContain('red-proof');
  });

  it('[RPR-02] a result that accepts the dispute itself passes too (valid)', async () => {
    const made = await gate(repair('pass', { input: { disputeAccepted: true } }));
    expect(made.result.kind).toBe('pass');
  });

  it('[RPR-03] with a later verdict of the PR, and with no dispute, specs that pass on the stubs are a finding (invalid)', async () => {
    const files = { [MARKERS]: `${ACCEPTED}\n${VERDICT}` };
    for (const patch of [{ files }, {}]) {
      const { result } = await gate(repair('pass', patch));
      expect(result).toMatchObject({ kind: 'follow-up', gate: 'red-proof' });
    }
  });

  it('[RPR-04] a repaired spec that does not load is a finding, and one that fails is the usual pass (exceptional, valid)', async () => {
    const files = { [MARKERS]: ACCEPTED, [GRAPH_FILE]: GRAPH };
    const broken = {
      ...rerunRule([INSIDE]),
      output: { code: 1, stdout: reportOf([loadError(INSIDE)]) },
    };
    expect((await gate(repair('pass', { files, rules: [broken] }))).result.kind).toBe('follow-up');
    const red = { ...broken, output: { code: 1, stdout: reportOf([assertion(INSIDE)]) } };
    const passed = await gate(repair('fail', { files, rules: [red] }));
    expect(passed.result).toMatchObject({ kind: 'pass', notes: [] });
  });

  it('[RPR-05] the saved red-files list covers the files outside the scope when the approved list was not read (valid)', async () => {
    const reason = 'the pull request body has no "Closes #<n>" line';
    const lines = [`${UNREAD}${reason}`, OUTSIDE, 'tools/project.json', HINT];
    const { result } = await gate(scope(lines, LISTED));
    expect(result.kind).toBe('pass');
    expect(JSON.stringify(result)).toContain('the red-files list that the order saved');
  });

  it('[RPR-06] a file that the saved list does not hold, a stub with logic and no saved list are refused as before (invalid)', async () => {
    const head = `${UNREAD}the pull request body has no "Closes #<n>" line`;
    const more = [head, OUTSIDE, 'tools/project.json', 'b.json', HINT];
    const stub = [head, OUTSIDE, 'tools/project.json', HINT, 'red-scope: a.ts:1 holds logic'];
    const plain = [head, OUTSIDE, 'tools/project.json', HINT];
    expect((await gate(scope(more, LISTED))).result.kind).toBe('follow-up');
    expect((await gate(scope(stub, LISTED))).result.kind).toBe('follow-up');
    expect((await gate(scope(plain, undefined))).result.kind).toBe('follow-up');
  });

  it('[RPR-07] a plan that is not approved is refused also when the saved list holds the file (exceptional)', async () => {
    const head = `${UNREAD}newest plan-review verdict is CHANGES_REQUESTED`;
    const { result } = await gate(scope([head, OUTSIDE, 'tools/project.json', HINT], LISTED));
    expect(result).toMatchObject({ kind: 'follow-up', gate: 'red-scope' });
    expect(whyOf(result)).toContain('CHANGES_REQUESTED');
  });
});
