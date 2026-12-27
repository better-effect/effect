import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { askedMarkOf, askedOnce } from '../src/gate-ask-once.ts';
import { findingsFollowUp, findingOf } from '../src/gate-findings.ts';
import type { Step } from '../src/gate-types.ts';
import { disputeStands, newestOf, runMarkersOf } from '../src/run-markers.ts';
import { setup } from './support/gate-bench.ts';

const line = (at: string, key: string, on: string): string =>
  `2026-12-0${at}T10:00:00Z ${key} ${on} https://x/1 FIRST LINE`;
const ACCEPTED = line('3', 'dispute-accepted', 'issue');

describe('the saved markers and the question that comes once: unit tests generated from this BDD description: Given the marker file of a run folder, When a gate reads it, Then each good line is one marker and the newest of a key is the last one (RMK-01, RMK-02), an accepted dispute stands until a later verdict on the PR (RMK-03), and a follow-up that asks once is a note the next time in the same run (RMK-04, RMK-05)', () => {
  it('[RMK-01] the lines give the time, the key and the place, and the newest of a key is found (valid)', () => {
    const markers = runMarkersOf(
      `${line('1', 'plan-ready', 'issue')}\n${line('2', 'plan-ready', 'issue')}\n`,
    );
    expect(markers).toHaveLength(2);
    expect(newestOf(markers, 'plan-ready')?.at).toBe('2026-12-02T10:00:00Z');
    expect(newestOf(markers, 'tests-ready')).toBeUndefined();
  });

  it('[RMK-02] an empty text and a line of another form give no marker (invalid, exceptional)', () => {
    expect(runMarkersOf('')).toStrictEqual([]);
    expect(runMarkersOf('none\n2026 plan-ready issue x')).toStrictEqual([]);
  });

  it('[RMK-03] an accepted dispute stands with no later verdict of the PR and falls with one (valid, invalid)', () => {
    const before = line('2', 'verdict-changes-requested', 'pull');
    const after = line('4', 'verdict-approved', 'pull');
    const plan = line('4', 'verdict-approved', 'issue');
    expect(disputeStands(runMarkersOf([before, ACCEPTED, plan].join('\n')))).toBe(true);
    expect(disputeStands(runMarkersOf([ACCEPTED, after].join('\n')))).toBe(false);
    expect(disputeStands([])).toBe(false);
  });

  it('[RMK-04] the first follow-up is asked and the second one is a note (valid)', async () => {
    const { deps } = setup();
    const at = { runDir: '/run', name: 'plan-files' };
    const step = findingsFollowUp('plan-files', [findingOf('a question')]);
    expect(await run(askedOnce(deps, at, step))).toStrictEqual({ kind: 'ok', value: step });
    expect(await run(askedOnce(deps, at, step))).toStrictEqual({
      kind: 'ok',
      value: { kind: 'ok', notes: ['plan-files: a question'] },
    });
    expect(askedMarkOf('/run', 'x')).toBe('/run/logs/gate-asked-x');
  });

  it('[RMK-05] a pass and a failed step stay as they are and leave no mark (invalid, exceptional)', async () => {
    const { deps } = setup();
    const at = { runDir: '/run', name: 'x' };
    const steps: readonly Step[] = [{ kind: 'ok' }, { kind: 'failed', cause: 'git' }];
    for (const step of steps) {
      expect(await run(askedOnce(deps, at, step))).toStrictEqual({ kind: 'ok', value: step });
    }
    expect(await run(deps.exists(askedMarkOf('/run', 'x')))).toMatchObject({ value: false });
  });
});
