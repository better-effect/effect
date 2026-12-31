import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { op, run, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  DEFAULT_LIMITS,
  leanScan,
  report,
  scanFile,
  scanInThreads,
  usageEvents,
} from '@better-effect/tools-otel-report';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import type { UnknownRecord } from '@better-effect/kernel/guards';
import type { SessionTelemetry } from '@better-effect/tools-otel-report';
import { OTEL_ENTRIES } from '@better-effect/zf-registry';
import { PickError } from '@better-effect/tools-pick';
import type { GhFailure } from '@better-effect/tools-pick';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import {
  MARKER_PAGE_SIZE,
  MARKER_PAGES_AT_ONCE,
  PULL_CONCURRENCY,
  claimMarkers,
  costTelemetry,
  linksQuery,
  linksQueryFor,
  workerReport,
} from '../src/index.ts';
import { scanWorker } from '../src/scan-worker-path.ts';
import type { GhRead } from '../src/index.ts';

rs.mock('node:os', () => ({
  ...rs.requireActual<object>('node:os'),
  availableParallelism: rs.fn(() => 0),
}));

const NOW = Date.parse('2026-12-16T10:00:00Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const THREE_DAYS = 4320 * MINUTE;
const FIXTURES = path.resolve(import.meta.dirname, 'fixtures/cost');
const REPOSITORY = 'better-effect/effect';
const RUNS_NO_PROMPT = path.join(FIXTURES, 'runs-no-prompt.json');
const MARKS = ['user_prompt', 'api_request', 'codex.sse_event'] as const;

const GROWN = ['sessions', 'tokensIn', 'tokensCached', 'tokensOut'] as const;

function expectGrowth(
  after: UnknownRecord | undefined,
  before: UnknownRecord | undefined,
  growth: readonly number[],
): void {
  for (const [index, key] of GROWN.entries()) {
    expect(Number(after?.[key])).toBe(Number(before?.[key]) + (growth[index] ?? 0));
  }
}

function slotsAndBriefs(sessions: readonly SessionTelemetry[]): readonly string[] {
  return sessions
    .filter((session) => session.brief !== undefined)
    .map((session) =>
      [session.key.harness, session.key.sessionID, session.slot, session.brief].join('|'),
    )
    .toSorted();
}
const FULL_PAGES = 20;
const LAST_PAGE = FULL_PAGES + 1;

function markerLine(issue: number): string {
  return JSON.stringify({
    issue,
    created: '2026-12-16T09:00:00Z',
    updated: '2026-12-16T09:10:00Z',
    body: `CLAIM stage=red worker=worker-${String(issue)} lease-until=2026-12-16T09:30:00Z`,
  });
}

function pageOf(args: readonly string[]): number {
  const found = args.map((arg) => /[?&]page=(?<page>\d+)/u.exec(arg)?.groups?.['page']);
  return Number(found.find((page) => page !== undefined) ?? '1');
}

interface Pages {
  readonly read: GhRead;
  readonly pages: number[];
  readonly peak: () => number;
}

function pagesReader(lastPage: number, failing: number | undefined): Pages {
  const pages: number[] = [];
  let flying = 0;
  let peak = 0;
  const read: GhRead = (args) =>
    op<{ errors: GhFailure }>('read-page')(async (ctx) => {
      const page = pageOf(args);
      pages.push(page);
      flying += 1;
      peak = Math.max(peak, flying);
      for (let wait = 0; wait < 5; wait += 1) await yieldNow();
      flying -= 1;
      if (page === failing) return ctx.fail(new PickError({ message: 'gh failed' }));
      if (page > lastPage) return '#0';
      const count = page === lastPage ? 3 : MARKER_PAGE_SIZE;
      return [`#${String(count)}`, markerLine(page)].join('\n');
    });
  return { read, pages, peak: () => peak };
}

describe('[worker-report-cost-speed] the cost run reads GitHub several calls at a time', () => {
  it('[WCS-01] reads the pages of the claim markers several at a time and keeps the page order', async () => {
    const source = pagesReader(LAST_PAGE, undefined);
    const result = await run(claimMarkers(REPOSITORY, NOW - THREE_DAYS, source.read));
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.value.map((marker) => marker.issue)).toStrictEqual(
      Array.from({ length: LAST_PAGE }, (_, index) => index + 1),
    );
    expect(new Set(source.pages).size).toBe(source.pages.length);
    expect(source.peak()).toBeGreaterThan(1);
    expect(source.peak()).toBeLessThanOrEqual(MARKER_PAGES_AT_ONCE);
  });

  it('[WCS-02] [regression] reads one short page of claim markers with one call', async () => {
    const source = pagesReader(1, undefined);
    const result = await run(claimMarkers(REPOSITORY, NOW - HOUR, source.read));
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.value.map((marker) => marker.issue)).toStrictEqual([1]);
    expect(source.pages).toStrictEqual([1]);
  });

  it('[WCS-03] fails when one page of the claim markers cannot be read', async () => {
    const source = pagesReader(LAST_PAGE, 3);
    const result = await run(claimMarkers(REPOSITORY, NOW - THREE_DAYS, source.read));
    expect(result.kind).toBe('failure');
  });

  it('[WCS-04] reads the link window as long as the cost window, and never under 48 hours', () => {
    const wanted = new Date(NOW - THREE_DAYS).toISOString();
    expect(linksQueryFor(NOW, THREE_DAYS)).toContain(`'${wanted}'`);
    const short = new Date(NOW - 48 * HOUR).toISOString();
    expect(linksQueryFor(NOW, 60 * MINUTE)).toContain(`'${short}'`);
  });

  it('[WCS-05] [regression] keeps the 48 hour link window of the normal report', () => {
    const short = new Date(NOW - 48 * HOUR).toISOString();
    expect(linksQuery(NOW)).toContain(`'${short}'`);
  });
});

describe('[worker-report-cost-speed-run] the cost run on the recorded fixtures', () => {
  let directory = '';
  const claims = readFileSync(path.join(FIXTURES, 'claims.jsonl'), 'utf8');
  const PULLS: Readonly<Record<string, string>> = { '100': '3601', '101': '', '102': '3602' };

  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), 'worker-report-cost-speed-'));
    for (const name of ['logs.jsonl', 'traces.jsonl']) {
      const target = path.join(directory, name);
      copyFileSync(path.join(FIXTURES, name), target);
      utimesSync(target, NOW / 1000, NOW / 1000);
    }
  });

  afterEach(() => {
    rs.mocked(availableParallelism).mockReturnValue(0);
    rmSync(directory, { recursive: true, force: true });
  });

  async function costRows(extra: readonly string[]): Promise<ReadonlyMap<string, UnknownRecord>> {
    const read: GhRead = (args): Op<string, GhFailure> =>
      op<{ errors: GhFailure }>('read')(async () => {
        await yieldNow();
        const requested = args.find((arg) => arg.startsWith('repos/')) ?? '';
        return requested.includes('issues/comments?') ? claims : '';
      });
    const result = await run(
      workerReport(
        [
          '--cost',
          '--json',
          '--dir',
          directory,
          '--window',
          '1440',
          '--prices',
          path.join(FIXTURES, 'prices.json'),
          ...extra,
        ],
        { env: {}, cwd: '/', now: NOW, read },
      ),
    );
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return new Map();
    const view: unknown = JSON.parse(result.value.text);
    const rows = isRecord(view) && isArray(view['rows']) ? view['rows'] : [];
    return new Map(rows.filter((row) => isRecord(row)).map((row) => [String(row['label']), row]));
  }

  it('[WCS-06] reads the pull request of each issue several at a time', async () => {
    let flying = 0;
    let peak = 0;
    const calls: string[] = [];
    const read: GhRead = (args): Op<string, GhFailure> =>
      op<{ errors: GhFailure }>('read')(async (ctx) => {
        const requested = args.find((arg) => arg.startsWith('repos/')) ?? '';
        if (requested.includes('issues/comments?')) return claims;
        const issue = /head=better-effect:issue-(?<issue>\d+)/u.exec(requested)?.groups?.['issue'];
        if (issue === undefined) return ctx.fail(new PickError({ message: 'gh failed' }));
        calls.push(issue);
        flying += 1;
        peak = Math.max(peak, flying);
        for (let wait = 0; wait < 5; wait += 1) await yieldNow();
        flying -= 1;
        return PULLS[issue] ?? '';
      });
    const result = await run(
      workerReport(
        [
          '--cost',
          '--dir',
          directory,
          '--window',
          '1440',
          '--runs',
          path.join(FIXTURES, 'runs.json'),
          '--prices',
          path.join(FIXTURES, 'prices.json'),
        ],
        { env: {}, cwd: '/', now: NOW, read },
      ),
    );
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.value.text).toContain('#3601');
    expect(result.value.text).toContain('#3602');
    expect(new Set(calls).size).toBe(calls.length);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(PULL_CONCURRENCY);
  });

  it('[WCS-07] [regression] reads the sessions and the usage events in one pass: the same slot and brief for each session, the same usage events', async () => {
    const window = 1440 * MINUTE;
    const together = await run(costTelemetry(directory, window, NOW));
    const sessions = await run(
      report(
        OTEL_ENTRIES,
        {
          directory,
          window,
          limits: DEFAULT_LIMITS,
          slot: undefined,
          session: undefined,
          all: true,
          json: false,
        },
        NOW,
      ),
    );
    const usage = await run(usageEvents(OTEL_ENTRIES, directory, NOW - window));
    expect(together.kind).toBe('ok');
    expect(sessions.kind).toBe('ok');
    expect(usage.kind).toBe('ok');
    if (together.kind !== 'ok' || sessions.kind !== 'ok' || usage.kind !== 'ok') return;
    if (sessions.value.kind !== 'ok') return;
    expect(together.value.usage).toStrictEqual(usage.value);
    expect(slotsAndBriefs(together.value.sessions)).toStrictEqual(
      slotsAndBriefs(sessions.value.value.sessions),
    );
    expect(together.value.usage.length).toBeGreaterThan(0);
  });

  it('[WCS-5624-1] reads the no-prompt fixture without dispatching a scan to a worker', async () => {
    const dispatch = rs.spyOn(Worker.prototype, 'postMessage');
    try {
      const rows = await costRows(['--runs', RUNS_NO_PROMPT]);
      expect(rows.get('#102')?.['label']).toBe('#102');
      expect(dispatch).not.toHaveBeenCalled();
    } finally {
      dispatch.mockRestore();
    }
  });

  it('[WCS-08] [regression] counts the usage of a session without a prompt line in the same row as before', async () => {
    const withoutExtra = await costRows(['--runs', RUNS_NO_PROMPT]);
    copyFileSync(
      path.join(FIXTURES, 'logs-no-prompt.jsonl'),
      path.join(directory, 'logs-no-prompt.jsonl'),
    );
    utimesSync(path.join(directory, 'logs-no-prompt.jsonl'), NOW / 1000, NOW / 1000);
    const withExtra = await costRows(['--runs', RUNS_NO_PROMPT]);
    expectGrowth(withExtra.get('#102'), withoutExtra.get('#102'), [1, 700, 3000, 70]);
    expectGrowth(withExtra.get('not linked'), withoutExtra.get('not linked'), [1, 4000, 1000, 200]);
    expect(withExtra.get('#100')).toStrictEqual(withoutExtra.get('#100'));
    expect(withExtra.get('#101')).toStrictEqual(withoutExtra.get('#101'));
  });

  it('[WCS-09] parses only the lines that carry a prompt or a usage event', () => {
    const file = path.join(directory, 'mixed.jsonl');
    writeFileSync(
      file,
      readFileSync(path.join(FIXTURES, 'logs.jsonl'), 'utf8') +
        readFileSync(path.join(FIXTURES, 'logs-no-prompt.jsonl'), 'utf8'),
    );
    const lines = readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => line !== '');
    const needed = lines.filter((line) => MARKS.some((mark) => line.includes(mark)));
    expect(needed.length).toBeLessThan(lines.length);
    const parse = rs.spyOn(JSON, 'parse');
    const answer = scanFile(OTEL_ENTRIES, { kind: 'logs', file, since: 0 });
    const parsed = parse.mock.calls.length;
    parse.mockRestore();
    expect(answer.kind).toBe('ok');
    expect(parsed).toBe(needed.length);
    if (answer.kind !== 'ok') return;
    expect(answer.value.prompts.length).toBeGreaterThan(0);
    expect(answer.value.usage.length).toBeGreaterThan(0);
  });

  it('[WCS-10] returns the prompts and the usage of a log file and only the usage of a trace file', () => {
    const logs = scanFile(OTEL_ENTRIES, {
      kind: 'logs',
      file: path.join(directory, 'logs.jsonl'),
      since: 0,
    });
    const traces = scanFile(OTEL_ENTRIES, {
      kind: 'traces',
      file: path.join(directory, 'traces.jsonl'),
      since: 0,
    });
    expect(logs.kind).toBe('ok');
    expect(traces.kind).toBe('ok');
    if (logs.kind !== 'ok' || traces.kind !== 'ok') return;
    expect(logs.value.prompts.map((prompt) => prompt.sessionID)).toContain('c-1');
    expect(traces.value.prompts).toStrictEqual([]);
    expect(traces.value.usage.map((event) => event.sessionID)).toStrictEqual(['ses_o1', 'ses_o2']);
  });

  it('[WCS-11] reads the files on worker threads, answers in the order of the jobs and fails only the job of a missing file', async () => {
    rs.mocked(availableParallelism).mockReturnValue(1);
    const jobs = [
      { kind: 'logs', file: path.join(directory, 'logs.jsonl'), since: 0 },
      { kind: 'traces', file: path.join(directory, 'traces.jsonl'), since: 0 },
      { kind: 'logs', file: path.join(directory, 'missing.jsonl'), since: 0 },
      { kind: 'logs', file: path.join(FIXTURES, 'logs-no-prompt.jsonl'), since: 0 },
    ] as const;
    const result = await scanInThreads({ entries: OTEL_ENTRIES, worker: scanWorker() }, jobs);
    expect(result.answers).toHaveLength(jobs.length);
    expect(result.threads).toBe(Math.min(jobs.length, availableParallelism()));
    expect(result.threads).toBe(1);
    for (const [index, job] of jobs.entries()) {
      if (job.file.endsWith('missing.jsonl')) continue;
      expect(result.answers[index]).toStrictEqual(scanFile(OTEL_ENTRIES, job));
    }
    expect(result.answers[2]?.kind).toBe('failure');
  });

  it('[WCS-12] scans a window of several files with the same usage events and the same slots as the full read', async () => {
    rs.mocked(availableParallelism).mockReturnValue(1);
    const extra = path.join(directory, 'logs-extra.jsonl');
    copyFileSync(path.join(FIXTURES, 'logs-no-prompt.jsonl'), extra);
    utimesSync(extra, (NOW + MINUTE) / 1000, (NOW + MINUTE) / 1000);
    const window = 1440 * MINUTE;
    const lean = await run(
      leanScan({ entries: OTEL_ENTRIES, worker: scanWorker() }, directory, NOW - window, NOW),
    );
    const full = await run(
      report(
        OTEL_ENTRIES,
        {
          directory,
          window,
          limits: DEFAULT_LIMITS,
          slot: undefined,
          session: undefined,
          all: true,
          json: false,
        },
        NOW,
      ),
    );
    const usage = await run(usageEvents(OTEL_ENTRIES, directory, NOW - window));
    expect(lean.kind).toBe('ok');
    expect(full.kind).toBe('ok');
    expect(usage.kind).toBe('ok');
    if (lean.kind !== 'ok' || full.kind !== 'ok' || usage.kind !== 'ok') return;
    if (full.value.kind !== 'ok') return;
    expect(lean.value.usage).toStrictEqual(usage.value);
    expect(slotsAndBriefs(lean.value.sessions)).toStrictEqual(
      slotsAndBriefs(full.value.value.sessions),
    );
  });
});
