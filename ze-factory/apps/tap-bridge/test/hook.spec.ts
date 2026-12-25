import { describe, expect, it } from '@rstest/core';
import { parseJson } from '@better-effect/tools-io';
import { hookEventOf, slimEvent, spoolName, turnOf } from '../src/model/hook.ts';

const SESSION = '0b1c2d3e-aaaa-bbbb-cccc-1234567890ab';

function line(type: string, content: unknown): string {
  return JSON.stringify({ type, message: { content } });
}

describe('session hooks: unit tests generated from this BDD description: Given the input that Claude Code gives a hook of the session, When the bridge reads it, Then it knows the session, the last reply and the transcript, a turn of the transcript is each text and each tool call after the known line, and a broken input or a broken line gives no text', () => {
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

  it('[HK-04] a turn is each text and each tool call after the last prompt, in order (valid)', () => {
    const transcript = [
      line('user', 'old prompt'),
      line('assistant', [{ type: 'text', text: 'old reply' }]),
      line('user', [{ type: 'text', text: 'go' }]),
      line('assistant', [{ type: 'thinking', thinking: 'hm' }]),
      line('assistant', [{ type: 'text', text: 'I read the issue.' }]),
      line('assistant', [
        {
          type: 'tool_use',
          name: 'mcp__github__issue_read',
          input: { owner: 'o', repo: 'r', issue_number: 7 },
        },
      ]),
      line('assistant', [{ type: 'tool_use', name: 'mcp__github__get_me', input: {} }]),
      line('user', [{ type: 'tool_result', content: 'secret data' }]),
      line('assistant', [{ type: 'text', text: 'Question 1' }]),
      '',
    ].join('\n');
    expect(turnOf(transcript, parseJson, undefined)).toEqual({
      text: 'I read the issue.\n\n- `issue_read {"issue_number":7}`\n- `get_me`\n\nQuestion 1',
      next: 9,
    });
  });

  it('[HK-05] a turn from a known line holds only the later lines, and a line past the end starts at the last prompt (valid, invalid)', () => {
    const transcript = [
      line('user', 'go'),
      line('assistant', [{ type: 'text', text: 'one' }]),
      line('assistant', [{ type: 'text', text: 'two' }]),
      '',
    ].join('\n');
    expect(turnOf(transcript, parseJson, 2)).toEqual({ text: 'two', next: 3 });
    expect(turnOf(transcript, parseJson, 3)).toEqual({ text: '', next: 3 });
    expect(turnOf(transcript, parseJson, 99).text).toBe('one\n\ntwo');
  });

  it('[HK-07] a turn skips a broken line, a half-written last line, a side chain and a long tool input is cut (exceptional)', () => {
    const side = JSON.stringify({
      type: 'assistant',
      isSidechain: true,
      message: { content: [{ type: 'text', text: 'side' }] },
    });
    const long = line('assistant', [
      { type: 'tool_use', name: 'x', input: { q: 'a'.repeat(500) } },
    ]);
    const half = line('assistant', [{ type: 'text', text: 'half' }]);
    const turn = turnOf(['{broken', side, long, half].join('\n'), parseJson, undefined);
    expect(turn.next).toBe(3);
    expect(turn.text.startsWith('- `x {"q":"aaa')).toBe(true);
    expect(turn.text).toHaveLength(164);
    expect(turnOf('', parseJson, undefined)).toEqual({ text: '', next: 0 });
  });

  it('[HK-08] the spool file of an event holds the session, the reply and the path only (valid)', () => {
    const event = hookEventOf(
      JSON.stringify({
        session_id: SESSION,
        transcript_path: '/h/s.jsonl',
        tool_response: { body: 'big' },
      }),
      parseJson,
    );
    const slim: unknown = JSON.parse(event.kind === 'ok' ? slimEvent(event.value) : '{}');
    expect(slim).toEqual({ session_id: SESSION, transcript_path: '/h/s.jsonl' });
  });

  it('[HK-06] spool names sort by time (valid)', () => {
    const names = [spoolName(1_000_000, SESSION), spoolName(999, SESSION)].toSorted();
    expect(names[0]).toBe(spoolName(999, SESSION));
    expect(names[0]?.endsWith(`${SESSION}.json`)).toBe(true);
  });
});
