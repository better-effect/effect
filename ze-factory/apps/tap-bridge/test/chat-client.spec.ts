import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import { isString, propertyOf } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { WebReply, WebRequest } from '../src/airlocks/http.ts';
import { BridgeError } from '../src/model/error.ts';
import { chatClient } from '../src/chat-client.ts';
import type { ChatInput, TokenSource } from '../src/chat-client.ts';
import { POST_TOOL, READ_TOOL } from '../src/config.ts';
import { done, failed, messageOf } from '../src/model/types.ts';

interface Call {
  readonly method: string;
  readonly params: unknown;
  readonly headers: Readonly<Record<string, string>>;
}

interface Fake {
  readonly input: ChatInput;
  readonly calls: Call[];
  readonly renewals: () => number;
}

type Answer = (call: Call, index: number) => { status: number; result?: unknown; raw?: string };

function tool(value: unknown): unknown {
  return { content: [{ type: 'text', text: JSON.stringify(value) }] };
}

function fake(answer: Answer, token?: Partial<TokenSource>): Fake {
  const calls: Call[] = [];
  let renewals = 0;
  const exchange = (request: WebRequest) =>
    op<{ errors: BridgeError }>('fake-exchange')(async (ctx): Promise<WebReply> => {
      const parsed = parseJson(request.body ?? '');
      const body: unknown = parsed.kind === 'ok' ? parsed.value : undefined;
      const call = {
        method: propertyOf(body, 'method', isString) ?? '',
        params: propertyOf(body, 'params', isKnown),
        headers: request.headers,
      };
      calls.push(call);
      const reply = answer(call, calls.length);
      if (reply.status === 0) return ctx.fail(new BridgeError({ message: 'socket closed' }));
      const text =
        reply.raw ??
        JSON.stringify({
          jsonrpc: '2.0',
          id: propertyOf(body, 'id', isKnown),
          result: reply.result,
        });
      return Promise.resolve({ status: reply.status, session: 'session-1', text });
    });
  return {
    calls,
    renewals: () => renewals,
    input: {
      endpoint: 'https://chat.example/mcp',
      roomId: 'room-1',
      timelineId: undefined,
      exchange,
      token: {
        current: async () => Promise.resolve(done('token-1')),
        renewed: async () => {
          renewals += 1;
          return Promise.resolve(done('token-2'));
        },
        ...token,
      },
    },
  };
}

const PAGE = { entries: [{ seq: 2, messageId: 'm2', kind: 'message', authorId: 'u', text: 'hi' }] };

function isKnown(value: unknown): value is unknown {
  return value !== undefined;
}

describe('chat client: unit tests generated from this BDD description: Given the address of the chat and a source of tokens, When the bridge reads the channel or posts a line, Then the client starts one session, calls the tool with the room, never asks the agent of the chat, renews the token once after a 401, and a bad status or a failed token is a failure', () => {
  it('[CC-01] the first read starts the session once and then calls the read tool with the room (valid)', async () => {
    const run = fake((call) => ({
      status: 200,
      result: call.method === 'initialize' ? {} : tool(PAGE),
    }));
    const client = chatClient(run.input);
    const first = await client.read(1);
    await client.read(2);
    expect(first.kind === 'ok' ? first.value.entries.map((entry) => entry.seq) : []).toEqual([2]);
    expect(run.calls.map((call) => call.method)).toEqual([
      'initialize',
      'tools/call',
      'tools/call',
    ]);
    expect(propertyOf(run.calls[1]?.params, 'name', isKnown)).toBe(READ_TOOL);
    expect(
      propertyOf(propertyOf(run.calls[1]?.params, 'arguments', isKnown), 'roomId', isKnown),
    ).toBe('room-1');
    expect(
      propertyOf(propertyOf(run.calls[1]?.params, 'arguments', isKnown), 'after', isKnown),
    ).toBe(1);
    expect(run.calls[0]?.headers['Authorization']).toBe('Bearer token-1');
    expect(run.calls[0]?.headers['Mcp-Session-Id']).toBeUndefined();
    expect(run.calls[1]?.headers['Mcp-Session-Id']).toBe('session-1');
  });

  it('[CC-02] a post carries the key, names the timeline and never asks the agent of the chat (valid)', async () => {
    const run = fake((call) => ({
      status: 200,
      result: call.method === 'initialize' ? {} : tool({ messageId: 'm9', askedAgent: false }),
    }));
    const posted = await chatClient({ ...run.input, timelineId: 'line-1' }).post('hello', 'key-1');
    expect(posted).toEqual({ kind: 'ok', value: { messageId: 'm9', askedAgent: false } });
    const args = propertyOf(run.calls[1]?.params, 'arguments', isKnown);
    expect(propertyOf(run.calls[1]?.params, 'name', isKnown)).toBe(POST_TOOL);
    expect(args).toEqual({
      roomId: 'room-1',
      timelineId: 'line-1',
      text: 'hello',
      askAgent: false,
      key: 'key-1',
    });
  });

  it('[CC-03] a 401 renews the token once and sends the call again (exceptional)', async () => {
    const run = fake((call, index) =>
      index === 1
        ? { status: 401, raw: '' }
        : { status: 200, result: call.method === 'initialize' ? {} : tool(PAGE) },
    );
    const read = await chatClient(run.input).read(0);
    expect(read.kind).toBe('ok');
    expect(run.renewals()).toBe(1);
    expect(run.calls[1]?.headers['Authorization']).toBe('Bearer token-2');
  });

  it('[CC-04] a 401 after the renewal and a 500 are failures that name the status (invalid)', async () => {
    const denied = await chatClient(fake(() => ({ status: 401, raw: '' })).input).read(0);
    expect(denied.kind === 'ok' ? '' : messageOf(denied)).toBe('the chat answered with status 401');
    const broken = await chatClient(fake(() => ({ status: 500, raw: 'oops' })).input).read(0);
    expect(broken.kind === 'ok' ? '' : messageOf(broken)).toBe('the chat answered with status 500');
  });

  it('[CC-05] with no token the client sends nothing (exceptional)', async () => {
    const run = fake(() => ({ status: 200, result: {} }), {
      current: async () => Promise.resolve(failed('no chat token')),
    });
    const read = await chatClient(run.input).read(0);
    expect(read.kind === 'ok' ? '' : messageOf(read)).toBe('no chat token');
    expect(run.calls).toEqual([]);
  });

  it('[CC-06] a failed start is tried again by the next call (exceptional)', async () => {
    const run = fake((call, index) =>
      index === 1
        ? { status: 503, raw: '' }
        : { status: 200, result: call.method === 'initialize' ? {} : tool(PAGE) },
    );
    const client = chatClient(run.input);
    expect((await client.read(0)).kind).toBe('failure');
    expect((await client.read(0)).kind).toBe('ok');
    expect(run.calls.map((call) => call.method)).toEqual([
      'initialize',
      'initialize',
      'tools/call',
    ]);
  });

  it('[CC-09] a session that the chat lost (404 or 400) is started again and the same call is sent once more (exceptional)', async () => {
    for (const status of [404, 400]) {
      const run = fake((call, index) => {
        if (index === 3) return { status, raw: '' };
        return { status: 200, result: call.method === 'initialize' ? {} : tool(PAGE) };
      });
      const client = chatClient(run.input);
      expect((await client.read(0)).kind).toBe('ok');
      expect((await client.read(1)).kind).toBe('ok');
      expect(run.calls.map((call) => call.method)).toEqual([
        'initialize',
        'tools/call',
        'tools/call',
        'initialize',
        'tools/call',
      ]);
      expect(run.calls[3]?.headers['Mcp-Session-Id']).toBeUndefined();
      expect(run.calls[4]?.params).toEqual(run.calls[2]?.params);
    }
  });

  it('[CC-10] a chat that answers 404 to every call gets one new start and then the failure (invalid)', async () => {
    const run = fake((call) =>
      call.method === 'initialize' ? { status: 200, result: {} } : { status: 404, raw: '' },
    );
    const read = await chatClient(run.input).read(0);
    expect(read.kind === 'ok' ? '' : messageOf(read)).toBe('the chat answered with status 404');
    expect(run.calls).toHaveLength(4);
  });

  it('[CC-08] a list call gives the items of the tool, and an answer that is no list is a failure (valid, invalid)', async () => {
    const run = fake((call) => ({
      status: 200,
      result: call.method === 'initialize' ? {} : tool([{ workspaceId: 'w-1', name: 'Team' }]),
    }));
    const listed = await chatClient(run.input).list('list_workspaces', {});
    expect(listed).toEqual({ kind: 'ok', value: [{ workspaceId: 'w-1', name: 'Team' }] });
    expect(propertyOf(run.calls[1]?.params, 'name', isKnown)).toBe('list_workspaces');
    const made = await chatClient(run.input).make('create_channel', { name: 'x' });
    expect(made.kind).toBe('ok');
    const odd = fake((call) => ({
      status: 200,
      result: call.method === 'initialize' ? {} : tool(PAGE),
    }));
    expect((await chatClient(odd.input).list('list_workspaces', {})).kind).toBe('failure');
  });

  it('[CC-07] a fault of the transport is a result and never an exception (exceptional)', async () => {
    const run = fake(() => ({ status: 0 }));
    const read = await chatClient(run.input).read(0);
    expect(read.kind).toBe('failure');
    expect(read.kind === 'ok' ? '' : messageOf(read)).toContain('socket closed');
  });
});
