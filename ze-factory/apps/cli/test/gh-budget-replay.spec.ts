import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { ok, panic, run } from '@better-effect/kernel';
import type { Clock } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { claimForFreeSlots } from '@better-effect/zf-claims';
import { COUNTED_TEXT, candidateRig, redIssue } from '@better-effect/zf-claims/testkit';
import { DEFAULT_GH_BUDGET } from '@better-effect/zf-model';
import type { QuestionScan } from '@better-effect/zf-model';
import type { Exec, TrackerPort } from '@better-effect/zf-ports';
import { sampleSlot, sampleState } from '@better-effect/zf-testkit';
import { ghCounter, trackerPort } from '@better-effect/zf-tracker-github';

const HOUR_FILE = path.resolve(import.meta.dirname, 'fixtures/gh-hour/hour.json');
const MINUTE_MS = 60_000;
const START = Date.parse('2026-12-20T10:00:00Z');
const PAGE = 100;
const OLD_COMMENTS = 15_000;
const OLD_STEP_MS = 17_280;
const BEATS_A_MINUTE = 25;
const PARALLEL = 4;
const CASE_MS = 120_000;

interface Minute {
  readonly refused: number;
  readonly runs: number;
  readonly restart: boolean;
  readonly posts: number;
  readonly reads: number;
}

const READ_KINDS = Object.freeze(['issues.comments', 'issues.get', 'issues.dependencies']);

function minutesIn(text: string): readonly Minute[] {
  const parsed: unknown = JSON.parse(text);
  const rows = isRecord(parsed) && Array.isArray(parsed['minutes']) ? parsed['minutes'] : [];
  return rows.map((row: unknown) => {
    const kinds = isRecord(row) ? row['kinds'] : undefined;
    if (!isRecord(row) || !isRecord(kinds)) return panic(new Error('the hour has a broken row'));
    const countOf = (kind: string): number => Number(kinds[kind] ?? 0);
    return {
      refused: Number(row['refused']),
      runs: Number(row['runs']),
      restart: row['restart'] === true,
      posts: countOf('issues.comments.post'),
      reads: READ_KINDS.reduce((sum, kind) => sum + countOf(kind), 0),
    };
  });
}

const readHour = (): readonly Minute[] => minutesIn(readFileSync(HOUR_FILE, 'utf8'));

async function stormReads(lines: number, stopOnLimit: boolean): Promise<number> {
  const numbers = Array.from({ length: lines }, (_, at) => at + 100);
  const slots = numbers.map((n) =>
    sampleSlot({ slot: `box-worker-${String(n)}`, agentId: `octo/box/box-worker-${String(n)}` }),
  );
  const r = candidateRig({
    numbers,
    issues: numbers.map((n) => redIssue(n)),
    state: sampleState({ slots }),
    limitsText: COUNTED_TEXT.replace(
      '`claim-parallel`: 1',
      `\`claim-parallel\`: ${String(PARALLEL)}`,
    ),
  });
  for (let at = 0; at < lines * 4; at += 1) r.tracker.failNext('createRef', 'rate-limited');
  const input = { now: r.clock.now(), exclude: [] };
  const ports = { ...r.ports, stopOnLimit, freshReads: 0 };
  const result = await claimForFreeSlots(ports, input)({});
  expect(result.kind === 'ok' ? result.value.claimed : result.kind).toStrictEqual([]);
  const reads = new Set(['issue', 'comments', 'dependencies']);
  return r.tracker.calls.filter((call) => reads.has(call.method)).length;
}

interface Row {
  readonly created: number;
  updated: number;
}

interface World {
  readonly rows: Row[];
  readonly time: { at: number };
  readonly exec: Exec;
}

function lineOf(row: Row, id: number): string {
  return JSON.stringify({
    id,
    body: 'note',
    user: { login: 'octo' },
    author_association: 'OWNER',
    created_at: new Date(row.created).toISOString(),
    updated_at: new Date(row.updated).toISOString(),
  });
}

function worldOf(): World {
  const time = { at: START };
  const rows: Row[] = Array.from({ length: OLD_COMMENTS }, (_, at) => {
    const made = START - (OLD_COMMENTS - at) * OLD_STEP_MS;
    return { created: made, updated: made };
  });
  const exec: Exec = (call) => async () => {
    const asked = call.args.find((arg) => arg.includes('/issues/comments?')) ?? '';
    if (asked === '') return Promise.resolve(ok({ code: 0, stdout: '', stderr: '' }));
    const query = new URLSearchParams(asked.slice(asked.indexOf('?')));
    const since = Date.parse(query.get('since') ?? '1970-01-01T00:00:00Z');
    const found =
      query.get('sort') === 'created'
        ? rows.toReversed()
        : rows.filter((row) => row.updated >= since);
    const from = (Number(query.get('page') ?? '1') - 1) * PAGE;
    const lines = found.slice(from, from + PAGE).map((row, at) => lineOf(row, from + at + 1));
    return Promise.resolve(ok({ code: 0, stdout: lines.join('\n'), stderr: '' }));
  };
  return { rows, time, exec };
}

async function questionReads(
  hour: readonly Minute[],
  folder: string,
  questionScan: QuestionScan,
): Promise<number> {
  const world = worldOf();
  const { rows, time } = world;
  const clock: Clock = { now: () => time.at, sleep: async () => Promise.resolve() };
  const counter = ghCounter();
  const start = (): TrackerPort =>
    trackerPort({
      repository: 'o/r',
      command: ['gh'],
      remoteRefs: () => async () => Promise.resolve(ok([])),
      bodyFolder: folder,
      exec: counter.wrap(world.exec),
      trustedLogins: [],
      budget: DEFAULT_GH_BUDGET,
      now: () => time.at,
      questionScan,
      questionFile: path.join(folder, 'question-scan.json'),
    });
  let port = start();
  await run(port.newestQuestion(1), {}, { clock });
  counter.tally();
  for (const minute of hour) {
    if (minute.restart) port = start();
    for (let at = 0; at < minute.posts; at += 1) rows.push({ created: time.at, updated: time.at });
    for (const row of rows.slice(-BEATS_A_MINUTE)) row.updated = time.at;
    const step = MINUTE_MS / Math.max(minute.runs, 1);
    for (let at = 0; at < minute.runs; at += 1) {
      const got = await run(port.newestQuestion(1), {}, { clock });
      expect(got.kind).toBe('ok');
      time.at += step;
    }
    if (minute.runs === 0) time.at += MINUTE_MS;
  }
  return counter.tally().kinds['issues.comments.all'] ?? 0;
}

describe('the GitHub calls of one real hour: unit tests generated from this BDD description: Given the counts of calls, refused claims, started runs and restarts of each minute of one hour of a runner, with no text and no name, When the claim walks and the question scans of that hour run again through the real code with the old and the new config, Then the walks of a shut lane read a small part of the lines (GHR-01), the scans read a small part of the pages (GHR-02), and a broken hour is refused and an empty hour costs nothing (GHR-03)', () => {
  let folder = '';
  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'zf-gh-hour-'));
  });
  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it(
    '[GHR-01] a refused claim ends the walk in place of a read of each line (valid)',
    async () => {
      const storms = readHour().filter((minute) => minute.refused > 0);
      let [before, after] = [0, 0];
      for (const { refused } of storms) {
        before += await stormReads(refused, false);
        after += await stormReads(refused, true);
      }
      expect(storms.reduce((sum, minute) => sum + minute.refused, 0)).toBe(378);
      expect([before, after]).toStrictEqual([1134, 81]);
    },
    CASE_MS,
  );

  it(
    '[GHR-02] the scan by creation time with its mark on disk reads a page or two for each order, also after a restart (valid)',
    async () => {
      const hour = readHour();
      const before = await questionReads(hour, path.join(folder, 'a'), 'updated');
      const after = await questionReads(hour, path.join(folder, 'b'), 'created');
      expect([before, after]).toStrictEqual([273, 123]);
      expect(hour.reduce((sum, minute) => sum + minute.reads, 0)).toBe(3415);
    },
    CASE_MS,
  );

  it('[GHR-03] a row with no kinds is refused, and an hour with no run costs no scan (invalid, exceptional)', async () => {
    expect(() => minutesIn('{"minutes":[{"refused":1}]}')).toThrow('the hour has a broken row');
    expect(minutesIn('{}')).toStrictEqual([]);
    const quiet = { refused: 0, runs: 0, restart: true, posts: 3, reads: 0 };
    expect(await questionReads([quiet], folder, 'created')).toBe(0);
  });
});
