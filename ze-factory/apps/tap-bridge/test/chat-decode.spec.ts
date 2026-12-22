import { describe, expect, it } from '@rstest/core';
import { parseJson } from '@better-effect/tools-io';
import { pageOf, postedOf, rpcResult, toolText } from '../src/model/chat-decode.ts';
import { messageOf } from '../src/model/types.ts';

function tool(value: unknown, isError = false): unknown {
  return { content: [{ type: 'text', text: JSON.stringify(value) }], isError };
}

describe('chat decode: unit tests generated from this BDD description: Given the answer of a tool call of the chat, When the bridge decodes it, Then it gets the entries or the posted message, and a refusal, a broken text or a missing field is a failure with a message', () => {
  it('[CD-01] a page gives its entries with the author id and the more flag (valid)', () => {
    const page = pageOf(
      tool({
        entries: [
          { seq: 3, messageId: 'm3', kind: 'message', authorId: 'u1', text: 'hi' },
          { seq: 4, messageId: 'm4', kind: 'notice' },
        ],
        more: true,
      }),
      parseJson,
    );
    expect(page.kind).toBe('ok');
    if (page.kind !== 'ok') return;
    expect(page.value.more).toBe(true);
    expect(page.value.entries).toEqual([
      { seq: 3, messageId: 'm3', kind: 'message', authorId: 'u1', text: 'hi' },
      { seq: 4, messageId: 'm4', kind: 'notice', authorId: undefined, text: '' },
    ]);
  });

  it('[CD-02] an entry with no sequence number or no id is left out (invalid)', () => {
    const page = pageOf(tool({ entries: [{ messageId: 'm', kind: 'message' }, 'x'] }), parseJson);
    expect(page.kind === 'ok' ? page.value.entries : undefined).toEqual([]);
  });

  it('[CD-03] an answer with no entries list is a failure (invalid)', () => {
    const page = pageOf(tool({ nothing: true }), parseJson);
    expect(page.kind).toBe('failure');
  });

  it('[CD-04] a refusal of the tool is a failure with the words of the chat (exceptional)', () => {
    const text = toolText({ content: [{ type: 'text', text: 'No such room.' }], isError: true });
    expect(text.kind).toBe('failure');
    if (text.kind === 'ok') return;
    expect(messageOf(text)).toBe('No such room.');
  });

  it('[CD-05] an answer with no text and a text that is not JSON are failures (exceptional)', () => {
    expect(toolText({ content: [] }).kind).toBe('failure');
    expect(toolText(undefined).kind).toBe('failure');
    expect(pageOf({ content: [{ type: 'text', text: '{' }] }, parseJson).kind).toBe('failure');
  });

  it('[CD-06] a posted message gives its id and whether the chat started its agent (valid)', () => {
    const posted = postedOf(tool({ messageId: 'm9', seq: 9, askedAgent: false }), parseJson);
    expect(posted).toEqual({ kind: 'ok', value: { messageId: 'm9', askedAgent: false } });
    const asked = postedOf(tool({ messageId: 'm9', askedAgent: true }), parseJson);
    expect(asked.kind === 'ok' ? asked.value.askedAgent : undefined).toBe(true);
  });

  it('[CD-07] a post answer with no message id is a failure (invalid)', () => {
    expect(postedOf(tool({ seq: 1 }), parseJson).kind).toBe('failure');
  });

  it('[CD-08] a JSON reply and an event-stream reply give the result of the call with the same id (valid)', () => {
    const plain = rpcResult(
      JSON.stringify({ jsonrpc: '2.0', id: 2, result: { a: 1 } }),
      2,
      parseJson,
    );
    expect(plain).toEqual({ kind: 'ok', value: { a: 1 } });
    const stream = [
      'event: message',
      `data: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress' })}`,
      `data: ${JSON.stringify({ jsonrpc: '2.0', id: 5, result: 'done' })}`,
      '',
    ].join('\n');
    expect(rpcResult(stream, 5, parseJson)).toEqual({ kind: 'ok', value: 'done' });
  });

  it('[CD-09] a reply for another id, an error reply and a broken body are failures (invalid, exceptional)', () => {
    const other = rpcResult(JSON.stringify({ id: 3, result: 1 }), 2, parseJson);
    expect(other.kind).toBe('failure');
    const refused = rpcResult(
      JSON.stringify({ id: 2, error: { message: 'denied' } }),
      2,
      parseJson,
    );
    expect(refused.kind === 'ok' ? '' : messageOf(refused)).toBe('denied');
    expect(rpcResult('<html>', 2, parseJson).kind).toBe('failure');
  });
});
