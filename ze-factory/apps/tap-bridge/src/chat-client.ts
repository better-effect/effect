import { timeout } from '@better-effect/core';
import { parseJson } from '@better-effect/tools-io';
import { httpExchange } from './airlocks/http.ts';
import type { WebReply } from './airlocks/http.ts';
import {
  CALL_METHOD,
  CALL_TIMEOUT_MS,
  CLIENT_NAME,
  MCP_PROTOCOL,
  PAGE_LIMIT,
  POST_TOOL,
  READ_TOOL,
} from './config.ts';
import { listOf, madeOf, pageOf, postedOf, rpcResult } from './model/chat-decode.ts';
import { done, failed } from './model/types.ts';
import type { ChatLists, ChatPort, Outcome } from './model/types.ts';

export interface TokenSource {
  readonly current: () => Promise<Outcome<string>>;
  readonly renewed: (refused: string) => Promise<Outcome<string>>;
}

export interface ChatInput {
  readonly endpoint: string;
  readonly roomId: string;
  readonly timelineId: string | undefined;
  readonly token: TokenSource;
  readonly exchange?: typeof httpExchange;
}

const UNAUTHORIZED = 401;
const LOST_SESSION: readonly number[] = Object.freeze([400, 404]);
const OK_LOW = 200;
const OK_HIGH = 299;

export function chatClient(input: ChatInput): ChatPort & ChatLists {
  const exchange = input.exchange ?? httpExchange;
  let session: string | undefined;
  let started = false;
  let next = 1;

  const send = async (token: string, body: unknown): Promise<Outcome<WebReply>> =>
    timeout(
      exchange({
        url: input.endpoint,
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'MCP-Protocol-Version': MCP_PROTOCOL,
          ...(session === undefined ? {} : { 'Mcp-Session-Id': session }),
        },
        body: JSON.stringify(body),
      }),
      CALL_TIMEOUT_MS,
    )({});

  const authorized = async (body: unknown): Promise<Outcome<WebReply>> => {
    const token = await input.token.current();
    if (token.kind !== 'ok') return token;
    const first = await send(token.value, body);
    if (first.kind !== 'ok' || first.value.status !== UNAUTHORIZED) return first;
    const renewed = await input.token.renewed(token.value);
    return renewed.kind === 'ok' ? send(renewed.value, body) : renewed;
  };

  const rpc = async (method: string, params: unknown): Promise<Outcome<unknown>> => {
    const id = next;
    next += 1;
    const sent = await authorized({ jsonrpc: '2.0', id, method, params });
    if (sent.kind !== 'ok') return sent;
    if (session !== undefined && LOST_SESSION.includes(sent.value.status)) {
      session = undefined;
      started = false;
    }
    if (sent.value.status < OK_LOW || sent.value.status > OK_HIGH) {
      return failed(`the chat answered with status ${String(sent.value.status)}`);
    }
    session = sent.value.session ?? session;
    return rpcResult(sent.value.text, id, parseJson);
  };

  const ready = async (): Promise<Outcome<unknown>> => {
    if (started) return done(undefined);
    const hello = await rpc('initialize', {
      protocolVersion: MCP_PROTOCOL,
      capabilities: {},
      clientInfo: { name: CLIENT_NAME, version: '0.1.0' },
    });
    started = hello.kind === 'ok';
    return hello;
  };

  const call = async (name: string, args: unknown): Promise<Outcome<unknown>> => {
    const hello = await ready();
    if (hello.kind !== 'ok') return hello;
    const sent = await rpc(CALL_METHOD, { name, arguments: args });
    if (sent.kind === 'ok' || started) return sent;
    const again = await ready();
    return again.kind === 'ok' ? rpc(CALL_METHOD, { name, arguments: args }) : again;
  };

  const place = {
    roomId: input.roomId,
    ...(input.timelineId === undefined ? {} : { timelineId: input.timelineId }),
  };

  return {
    list: async (tool, args) => {
      const result = await call(tool, args);
      return result.kind === 'ok' ? listOf(result.value, parseJson) : result;
    },
    make: async (tool, args) => {
      const result = await call(tool, args);
      return result.kind === 'ok' ? madeOf(result.value, parseJson) : result;
    },
    read: async (after) => {
      const result = await call(READ_TOOL, { ...place, after, limit: PAGE_LIMIT });
      return result.kind === 'ok' ? pageOf(result.value, parseJson) : result;
    },
    post: async (text, key) => {
      const result = await call(POST_TOOL, { ...place, text, askAgent: false, key });
      return result.kind === 'ok' ? postedOf(result.value, parseJson) : result;
    },
  };
}
