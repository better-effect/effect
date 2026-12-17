import { copyFileSync, mkdtempSync, readFileSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { op, run, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { DEFAULT_LIMITS, report, usageEvents } from '@better-effect/tools-otel-report';
import { PickError } from '@better-effect/tools-pick';
import type { GhFailure } from '@better-effect/tools-pick';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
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
import type { GhRead } from '../src/index.ts';

const NOW = Date.parse('2026-12-16T10:00:00Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const THREE_DAYS = 4320 * MINUTE;
const FIXTURES = path.resolve(import.meta.dirname, 'fixtures/cost');
const REPOSITORY = 'better-effect/effect';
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
    rmSync(directory, { recursive: true, force: true });
  });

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

  it('[WCS-07] reads the sessions and the usage events in one pass with the same result as two reads', async () => {
    const window = 1440 * MINUTE;
    const together = await run(costTelemetry(directory, window, NOW));
    const sessions = await run(
      report(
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
    const usage = await run(usageEvents(directory, NOW - window));
    expect(together.kind).toBe('ok');
    expect(sessions.kind).toBe('ok');
    expect(usage.kind).toBe('ok');
    if (together.kind !== 'ok' || sessions.kind !== 'ok' || usage.kind !== 'ok') return;
    if (sessions.value.kind !== 'ok') return;
    expect(together.value.usage).toStrictEqual(usage.value);
    expect(together.value.sessions).toStrictEqual(sessions.value.value.sessions);
    expect(together.value.usage.length).toBeGreaterThan(0);
  });
});
