import { unreachable } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { err, run } from '@better-effect/kernel';
import { StateError } from '@better-effect/zf-model';
import { fakeFiles } from '@better-effect/zf-testkit';
import { DEFAULT_REPORT_HOURS, HOUR_MS, reportLines, sinceOf } from '../src/report-run.ts';
import type { ReportDeps } from '../src/report-run.ts';

const HOME = '/home/octo/.better-effect/agent-director';
const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);

function endedLine(runName: string, at: string, detail: Readonly<Record<string, unknown>>): string {
  return JSON.stringify({
    at,
    slot: 'w1',
    runId: runName,
    event: 'run-ended',
    detail: { outcome: 'handed-off', cause: null, ...detail },
  });
}

function depsOf(files: ReportDeps['files']): ReportDeps {
  return { files, env: {}, userHome: '/home/octo', now: () => NOW };
}

async function linesOf(deps: ReportDeps, short: boolean, from = NOW - HOUR_MS): Promise<string> {
  const result = await run(reportLines(deps, { from, root: undefined, short }));
  return result.kind === 'ok'
    ? result.value.join('\n')
    : unreachable(`report ended as ${result.kind}`);
}

describe('report run: unit tests generated from this BDD description: Given the event log of the home folder, When the report lines are made for the whole report or for the short form of the end of a run, Then the window starts the given number of hours back and is 24 hours by default, the short form has the orders and the tokens of the events since the start only, a log that cannot be read or that is missing is told in one line and the report goes on with no events', () => {
  it('[ADRP-01] the window is the given hours back, and 24 hours by default (valid)', () => {
    expect(sinceOf(undefined, NOW)).toBe(NOW - DEFAULT_REPORT_HOURS * HOUR_MS);
    expect(sinceOf(6, NOW)).toBe(NOW - 6 * HOUR_MS);
    expect(DEFAULT_REPORT_HOURS).toBe(24);
  });

  it('[ADRP-02] the short form counts only the orders that ended since the start of this run and shows their tokens (valid)', async () => {
    const text = [
      endedLine('o/m/w1@20261220T080000Z', '2026-12-20T08:00:00.000Z', {
        state: 'plan',
        tokens: 9000,
      }),
      endedLine('o/m/w1@20261220T110000Z', '2026-12-20T11:30:00.000Z', {
        state: 'red',
        tokens: 700,
      }),
    ].join('\n');
    const files = fakeFiles({ texts: { [`${HOME}/events.jsonl`]: text } });
    const short = await linesOf(depsOf(files), true);
    expect(short).toContain('Report of this run: 1 orders');
    expect(short).toContain('tokens known for 1 of 1 orders');
    expect(short).toContain('700');
    expect(short).not.toContain('9000');
    expect(short).not.toContain('Heavy queue');
  });

  it('[ADRP-03] a log that cannot be read is told in one line and the report goes on (invalid)', async () => {
    const base = fakeFiles();
    const broken: ReportDeps['files'] = {
      ...base,
      readText: (file) => async () =>
        Promise.resolve(err(new StateError({ message: 'permission denied', file, problems: [] }))),
    };
    const text = await linesOf(depsOf(broken), false);
    expect(text).toContain(`report: cannot read ${HOME}/events.jsonl: permission denied`);
    expect(text).toContain('orders: 0');
  });

  it('[ADRP-04] a missing log and a log of broken lines are told and counted as unreadable (exceptional)', async () => {
    const missing = await linesOf(depsOf(fakeFiles()), true);
    expect(missing).toContain(`report: no event log at ${HOME}/events.jsonl`);
    const files = fakeFiles({ texts: { [`${HOME}/events.jsonl`]: 'broken\n{"x":1}\n' } });
    expect(await linesOf(depsOf(files), true)).toContain('unreadable: 2');
  });

  it('[ADRP-05] the rotated files and the current file are read in time order, so the runs of every file are in the report (valid)', async () => {
    const files = fakeFiles({
      texts: {
        [`${HOME}/events.3.jsonl`]: `${endedLine('o/m/w1@20261220T100000Z', '2026-12-20T11:10:00.000Z', { state: 'plan', tokens: 1 })}\n`,
        [`${HOME}/events.2.jsonl`]: `${endedLine('o/m/w1@20261220T103000Z', '2026-12-20T11:20:00.000Z', { state: 'plan', tokens: 1 })}\n`,
        [`${HOME}/events.1.jsonl`]: `${endedLine('o/m/w1@20261220T110000Z', '2026-12-20T11:30:00.000Z', { state: 'red', tokens: 1 })}\n`,
        [`${HOME}/events.jsonl`]: `${endedLine('o/m/w1@20261220T113000Z', '2026-12-20T11:40:00.000Z', { state: 'red', tokens: 1 })}\n`,
      },
    });
    const short = await linesOf(depsOf(files), true);
    expect(short).toContain('Report of this run: 4 orders');
  });

  it('[ADRP-06] a missing rotated file between two present files does not stop the read (exceptional)', async () => {
    const files = fakeFiles({
      texts: {
        [`${HOME}/events.3.jsonl`]: `${endedLine('o/m/w1@20261220T100000Z', '2026-12-20T11:10:00.000Z', { state: 'plan', tokens: 1 })}\n`,
        [`${HOME}/events.jsonl`]: `${endedLine('o/m/w1@20261220T113000Z', '2026-12-20T11:40:00.000Z', { state: 'red', tokens: 1 })}\n`,
      },
    });
    expect(await linesOf(depsOf(files), true)).toContain('Report of this run: 2 orders');
  });

  it('[ADRP-07] a rotated file whose last change is older than the window is not read, nor the files older than it (invalid)', async () => {
    const base = fakeFiles({
      texts: {
        [`${HOME}/events.2.jsonl`]: `${endedLine('o/m/w1@20261220T090000Z', '2026-12-20T11:10:00.000Z', { state: 'plan', tokens: 1 })}\n`,
        [`${HOME}/events.1.jsonl`]: `${endedLine('o/m/w1@20261220T100000Z', '2026-12-20T11:20:00.000Z', { state: 'plan', tokens: 1 })}\n`,
        [`${HOME}/events.jsonl`]: `${endedLine('o/m/w1@20261220T113000Z', '2026-12-20T11:40:00.000Z', { state: 'red', tokens: 1 })}\n`,
      },
    });
    const read: string[] = [];
    const files: ReportDeps['files'] = {
      ...base,
      runs: {
        ...base.runs,
        modifiedAt: (_dir, name) => async () =>
          Promise.resolve({
            kind: 'ok' as const,
            value: name === 'events.1.jsonl' ? NOW - 5 * HOUR_MS : undefined,
          }),
      },
      readText: (file) => {
        read.push(file);
        return base.readText(file);
      },
    };
    const short = await linesOf(depsOf(files), true);
    expect(short).toContain('Report of this run: 1 orders');
    expect(read).not.toContain(`${HOME}/events.1.jsonl`);
    expect(read).not.toContain(`${HOME}/events.2.jsonl`);
  });

  it('[ADRP-08] the full form starts with the activity and the tables follow, and the end of the window cuts later runs (valid)', async () => {
    const text = [
      endedLine('o/m/w1@20261220T110000Z', '2026-12-20T11:20:00.000Z', { state: 'red' }),
      endedLine('o/m/w2@20261220T110000Z', '2026-12-20T11:50:00.000Z', { state: 'red' }),
    ].join('\n');
    const files = fakeFiles({ texts: { [`${HOME}/events.jsonl`]: text } });
    const ask = { from: NOW - HOUR_MS, to: NOW - HOUR_MS / 2, root: undefined, short: false };
    const result = await run(reportLines(depsOf(files), ask));
    const lines = result.kind === 'ok' ? result.value : unreachable('the report did not end');
    expect(lines[0]).toContain('Activity of the agent-director: 2026-12-20T11:00:00Z');
    expect(lines).toContain('orders: 1');
  });

  it('[ADRP-09] the JSON form is one document with the activity and the tables, and a missing log is its problem field (valid, exceptional)', async () => {
    const ask = { from: NOW - HOUR_MS, root: undefined, short: false, json: true };
    const result = await run(reportLines(depsOf(fakeFiles()), ask));
    const lines = result.kind === 'ok' ? result.value : unreachable('the report did not end');
    expect(JSON.parse(lines.join('\n'))).toMatchObject({
      version: 1,
      problem: `report: no event log at ${HOME}/events.jsonl`,
      activity: { runs: [], events: 0 },
      report: { ends: [] },
    });
  });
});
