import { describe, expect, it } from '@rstest/core';
import { parseJson } from '@better-effect/tools-io';
import { hookEventOf, lastReplyOf, spoolName } from '../src/model/hook.ts';

const SESSION = '0b1c2d3e-aaaa-bbbb-cccc-1234567890ab';

function line(type: string, content: unknown): string {
  return JSON.stringify({ type, message: { content } });
}

describe('stop hook: unit tests generated from this BDD description: Given the input that Claude Code gives its Stop hook, When the bridge reads it, Then it knows the session and the last reply, from the input or from the transcript, and a broken input gives no reply', () => {
  it('[HK-01] the input names the session and the last reply (valid)', () => {
    const event = hookEventOf(
      JSON.stringify({ session_id: SESSION, last_assistant_message: 'Question 1 …' }),
      parseJson,
    );
    expect(event).toEqual({
      kind: 'ok',
      value: { session: SESSION, reply: 'Question 1 …', transcript: undefined },
    });
  });

  it('[HK-02] the input with a transcript path keeps only a .jsonl path (valid, invalid)', () => {
    const good = hookEventOf(
      JSON.stringify({ session_id: SESSION, transcript_path: '/h/.claude/p/s.jsonl' }),
      parseJson,
    );
    expect(good.kind === 'ok' ? good.value.transcript : '').toBe('/h/.claude/p/s.jsonl');
    const bad = hookEventOf(
      JSON.stringify({ session_id: SESSION, transcript_path: '/etc/passwd' }),
      parseJson,
    );
    expect(bad.kind === 'ok' ? bad.value.transcript : '').toBeUndefined();
  });

  it('[HK-03] an input with no session, with a path-like session, or that is not JSON is a failure (invalid, exceptional)', () => {
    expect(hookEventOf('{}', parseJson).kind).toBe('failure');
    expect(hookEventOf(JSON.stringify({ session_id: '../x' }), parseJson).kind).toBe('failure');
    expect(hookEventOf('not json', parseJson).kind).toBe('failure');
  });

  it('[HK-04] the last reply of a transcript is the text of its last assistant line (valid)', () => {
    const transcript = [
      line('user', [{ type: 'text', text: 'go' }]),
      line('assistant', [{ type: 'text', text: 'first' }]),
      line('assistant', [
        { type: 'tool_use', name: 'x' },
        { type: 'text', text: 'second' },
        { type: 'text', text: 'part' },
      ]),
      line('assistant', [{ type: 'tool_use', name: 'y' }]),
      '',
    ].join('\n');
    expect(lastReplyOf(transcript, parseJson)).toBe('second\npart');
  });

  it('[HK-05] a transcript with no assistant text or with broken lines gives no reply (exceptional)', () => {
    expect(lastReplyOf('', parseJson)).toBeUndefined();
    expect(lastReplyOf('{broken\n{"type":"assistant"}', parseJson)).toBeUndefined();
  });

  it('[HK-06] spool names sort by time (valid)', () => {
    const names = [spoolName(1_000_000, SESSION), spoolName(999, SESSION)].toSorted();
    expect(names[0]).toBe(spoolName(999, SESSION));
    expect(names[0]?.endsWith(`${SESSION}.json`)).toBe(true);
  });
});
