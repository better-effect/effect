import { describe, expect, it } from '@rstest/core';
import { memorySessions } from '@better-effect/zf-harness-contract/testkit';
import { claudeTelemetry } from '../src/otel/index.ts';

const HOME = '/home/kit';
const SESSION = '7c1f2a9e-0000-4000-8000-000000000001';
const TRANSCRIPT = `${HOME}/.claude/projects/-home-kit-work/${SESSION}.jsonl`;
const HEAD = '{"sessionId":"s","cwd":"/home/kit/work","gitBranch":"HEAD"}\n';

describe('claude sessions: unit tests generated from this BDD description: Given the session files that Claude Code keeps under its projects folder and the process name of the program, When the entry looks up the folder of a session, Then the folder is read from the head of the transcript in any project folder (CLS-01), a session without a transcript, a missing projects folder and a session name with a path or a quote give no folder (CLS-02), and the entry names the claude process and no shared process (CLS-03)', () => {
  it('[CLS-01] the folder of a session is the working directory in the head of its transcript (valid)', () => {
    const { files } = memorySessions({
      [`${HOME}/.claude/projects/-other/${SESSION}x.jsonl`]: '{"cwd":"/no"}',
      [TRANSCRIPT]: HEAD,
    });
    expect(claudeTelemetry.sessionDirectory(files, HOME, SESSION, 0)).toBe('/home/kit/work');
  });

  it('[CLS-02] an unknown session, a missing projects folder and a hostile session name give no folder, and the hostile name opens no path (invalid, exceptional)', () => {
    const { files } = memorySessions({ [TRANSCRIPT]: HEAD });
    expect(claudeTelemetry.sessionDirectory(files, HOME, 'unknown', 0)).toBeUndefined();
    expect(
      claudeTelemetry.sessionDirectory(memorySessions({}).files, HOME, SESSION, 0),
    ).toBeUndefined();
    expect(claudeTelemetry.sessionDirectory(files, HOME, '../x', 0)).toBeUndefined();
    expect(claudeTelemetry.sessionDirectory(files, HOME, "a' or 1=1", 0)).toBeUndefined();
    expect(
      claudeTelemetry.sessionDirectory(
        memorySessions({ [TRANSCRIPT]: 'no field' }).files,
        HOME,
        SESSION,
        0,
      ),
    ).toBeUndefined();
  });

  it('[CLS-03] the entry names the claude process and no shared process (valid)', () => {
    expect(claudeTelemetry.processNames).toStrictEqual(['claude']);
    expect(claudeTelemetry.quirks.sharedProcess).toBe(false);
  });
});
