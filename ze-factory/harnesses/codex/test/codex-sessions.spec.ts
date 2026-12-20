import { describe, expect, it } from '@rstest/core';
import { memorySessions } from '@better-effect/zf-harness-contract/testkit';
import { codexTelemetry } from '../src/otel/index.ts';
import { CODEX_DAYS, dayFolders } from '../src/otel/session-directory.ts';

const HOME = '/home/kit';
const SESSION = '019b0000-aaaa-7000-8000-000000000002';
const NOW = Date.parse('2026-12-20T10:00:00Z');
const TRANSCRIPT = `${HOME}/.codex/sessions/2026/12/18/rollout-2026-12-18T09-00-00-${SESSION}.jsonl`;
const HEAD = '{"type":"session_meta","payload":{"cwd":"/home/kit/work"}}\n';

describe('codex sessions: unit tests generated from this BDD description: Given the day folders in which Codex keeps its rollout files and the process name of the program, When the entry looks up the folder of a session, Then the four last day folders are searched and the folder is read from the head of the rollout file (CXS-01), a session older than the window, a missing folder and a hostile session name give no folder (CXS-02), the day folders are four and in the home (CXS-03), and the entry names the codex process and a shared process (CXS-04)', () => {
  it('[CXS-01] the folder of a session is the working directory in the head of its rollout file in one of the last four days (valid)', () => {
    const { files } = memorySessions({ [TRANSCRIPT]: HEAD });
    expect(codexTelemetry.sessionDirectory(files, HOME, SESSION, NOW)).toBe('/home/kit/work');
  });

  it('[CXS-02] a session outside the window, a missing folder and a hostile session name give no folder (invalid, exceptional)', () => {
    const { files } = memorySessions({ [TRANSCRIPT]: HEAD });
    const later = NOW + 5 * 86_400_000;
    expect(codexTelemetry.sessionDirectory(files, HOME, SESSION, later)).toBeUndefined();
    expect(
      codexTelemetry.sessionDirectory(memorySessions({}).files, HOME, SESSION, NOW),
    ).toBeUndefined();
    expect(codexTelemetry.sessionDirectory(files, HOME, '../x', NOW)).toBeUndefined();
    expect(codexTelemetry.sessionDirectory(files, HOME, '', NOW)).toBeUndefined();
  });

  it('[CXS-03] the day folders are four, newest first, and all inside the home (valid)', () => {
    expect(dayFolders(HOME, NOW)).toHaveLength(CODEX_DAYS);
    expect(dayFolders(HOME, NOW)).toStrictEqual([
      `${HOME}/.codex/sessions/2026/12/20`,
      `${HOME}/.codex/sessions/2026/12/19`,
      `${HOME}/.codex/sessions/2026/12/18`,
      `${HOME}/.codex/sessions/2026/12/17`,
    ]);
  });

  it('[CXS-04] the entry names the codex process and a shared process (valid)', () => {
    expect(codexTelemetry.processNames).toStrictEqual(['codex']);
    expect(codexTelemetry.quirks.sharedProcess).toBe(true);
  });
});
