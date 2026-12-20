import { describe, expect, it } from '@rstest/core';
import { memorySessions } from '@better-effect/zf-harness-contract/testkit';
import { grokTelemetry } from '../src/otel/index.ts';

const HOME = '/home/kit';
const SESSION = '01a273cd-20c8-7092-8712-1828f490fa3d';
const FOLDER = '%2FUsers%2Fowner%2Fwork%2Feffect';

describe('grok sessions: unit tests generated from this BDD description: Given the sessions folder in which Grok keeps one folder per working directory and the process name of the program, When the entry looks up the folder of a session, Then the decoded name of the folder that holds the session is the answer (GKS-01), an unknown session, a missing sessions folder and a hostile session name give no folder (GKS-02), and the entry names the grok process and no shared process (GKS-03)', () => {
  it('[GKS-01] the folder of a session is the decoded name of the folder that holds it (valid)', () => {
    const { files } = memorySessions({
      [`${HOME}/.grok/sessions/other/zzz/x`]: '',
      [`${HOME}/.grok/sessions/${FOLDER}/${SESSION}/events.jsonl`]: '',
    });
    expect(grokTelemetry.sessionDirectory(files, HOME, SESSION, 0)).toBe(
      '/Users/owner/work/effect',
    );
  });

  it('[GKS-02] an unknown session, a missing sessions folder and a hostile session name give no folder (invalid, exceptional)', () => {
    const { files } = memorySessions({
      [`${HOME}/.grok/sessions/${FOLDER}/${SESSION}/events.jsonl`]: '',
    });
    expect(grokTelemetry.sessionDirectory(files, HOME, 'unknown', 0)).toBeUndefined();
    expect(
      grokTelemetry.sessionDirectory(memorySessions({}).files, HOME, SESSION, 0),
    ).toBeUndefined();
    expect(grokTelemetry.sessionDirectory(files, HOME, '../x', 0)).toBeUndefined();
  });

  it('[GKS-03] the entry names the grok process and no shared process (valid)', () => {
    expect(grokTelemetry.processNames).toStrictEqual(['grok']);
    expect(grokTelemetry.quirks.sharedProcess).toBe(false);
  });
});
