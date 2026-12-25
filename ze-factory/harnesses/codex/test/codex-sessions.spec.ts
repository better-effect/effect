import { describe, expect, it } from '@rstest/core';
import { memorySessions } from '@better-effect/zf-harness-contract/testkit';
import { codexTelemetry } from '../src/otel/index.ts';
import { CODEX_DAY_FOLDERS, dayFolders } from '../src/otel/session-directory.ts';

const HOME = '/home/kit';
const SESSION = '019b0000-aaaa-7000-8000-000000000002';
const NOW = Date.parse('2026-12-20T10:00:00Z');
const TRANSCRIPT = `${HOME}/.codex/sessions/2026/12/18/rollout-2026-12-18T09-00-00-${SESSION}.jsonl`;
const HEAD = '{"type":"session_meta","payload":{"cwd":"/home/kit/work"}}\n';

describe('codex sessions: unit tests generated from this BDD description: Given the day folders in which Codex keeps its rollout files and the process name of the program, When the entry looks up the folder of a session, Then the day folders are found by their names, newest first, at most 31 of them, and the folder is read from the head of the rollout file (CXS-01), a session in no listed folder, a missing folder and a hostile session name give no folder (CXS-02), the day folders are listed newest first and are inside the home (CXS-03), the entry names the codex process and a shared process (CXS-04), and a session in a local-date folder, a session twenty days old and a session that is not there are told apart (CXS-05, CXS-06, CXS-07)', () => {
  it('[CXS-01] the folder of a session is the working directory in the head of its rollout file in one of the day folders (valid)', () => {
    const { files } = memorySessions({ [TRANSCRIPT]: HEAD });
    expect(codexTelemetry.sessionDirectory(files, HOME, SESSION, NOW)).toBe('/home/kit/work');
  });

  it('[CXS-02] a session in no folder, a missing folder and a hostile session name give no folder (invalid, exceptional)', () => {
    const { files } = memorySessions({ [TRANSCRIPT]: HEAD });
    const other = '019b0000-aaaa-7000-8000-000000000003';
    expect(codexTelemetry.sessionDirectory(files, HOME, other, NOW)).toBeUndefined();
    expect(
      codexTelemetry.sessionDirectory(memorySessions({}).files, HOME, SESSION, NOW),
    ).toBeUndefined();
    expect(codexTelemetry.sessionDirectory(files, HOME, '../x', NOW)).toBeUndefined();
    expect(codexTelemetry.sessionDirectory(files, HOME, '', NOW)).toBeUndefined();
  });

  it('[CXS-03] the day folders are listed newest first across months and years, and all inside the home (valid)', () => {
    const base = `${HOME}/.codex/sessions`;
    const { files } = memorySessions({
      [`${base}/2026/11/30/a.jsonl`]: '',
      [`${base}/2026/12/02/a.jsonl`]: '',
      [`${base}/2025/12/31/a.jsonl`]: '',
      [`${base}/2026/12/20/a.jsonl`]: '',
    });
    expect(dayFolders(files, HOME)).toStrictEqual([
      `${base}/2026/12/20`,
      `${base}/2026/12/02`,
      `${base}/2026/11/30`,
      `${base}/2025/12/31`,
    ]);
    expect(CODEX_DAY_FOLDERS).toBe(31);
  });

  it('[CXS-04] the entry names the codex process and a shared process (valid)', () => {
    expect(codexTelemetry.processNames).toStrictEqual(['codex']);
    expect(codexTelemetry.quirks.sharedProcess).toBe(true);
  });

  it('[CXS-05] a session in a folder of the local date, a day after the UTC date, is found (valid)', () => {
    const local = `${HOME}/.codex/sessions/2026/12/21/rollout-2026-12-21T01-00-00-${SESSION}.jsonl`;
    const { files } = memorySessions({ [local]: HEAD });
    expect(codexTelemetry.sessionDirectory(files, HOME, SESSION, NOW)).toBe('/home/kit/work');
  });

  it('[CXS-06] a session twenty days old is found, and one in the thirty-second day folder is not (valid, invalid)', () => {
    const old = `${HOME}/.codex/sessions/2026/11/30/rollout-2026-11-30T09-00-00-${SESSION}.jsonl`;
    expect(
      codexTelemetry.sessionDirectory(memorySessions({ [old]: HEAD }).files, HOME, SESSION, NOW),
    ).toBe('/home/kit/work');
    const days = Array.from({ length: 31 }, (_, at) => String(at + 1).padStart(2, '0'));
    const seed = Object.fromEntries(
      days.map((day) => [`${HOME}/.codex/sessions/2026/12/${day}/x.jsonl`, '']),
    );
    const far = `${HOME}/.codex/sessions/2026/11/29/rollout-${SESSION}.jsonl`;
    const { files } = memorySessions({ ...seed, [far]: HEAD });
    expect(codexTelemetry.sessionDirectory(files, HOME, SESSION, NOW)).toBeUndefined();
  });

  it('[CXS-07] a home with no sessions folder and folders with other names give no folder (exceptional)', () => {
    expect(
      codexTelemetry.sessionDirectory(memorySessions({}).files, HOME, SESSION, NOW),
    ).toBeUndefined();
    const odd = `${HOME}/.codex/sessions/notes/today/rollout-${SESSION}.jsonl`;
    expect(
      codexTelemetry.sessionDirectory(memorySessions({ [odd]: HEAD }).files, HOME, SESSION, NOW),
    ).toBeUndefined();
  });
});
