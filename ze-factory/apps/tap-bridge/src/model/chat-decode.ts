import {
  isArray,
  isBoolean,
  isNumber,
  isRecord,
  isString,
  propertyOf,
} from '@better-effect/kernel/guards';
import { done, failed } from './types.ts';
import type { ChatEntry, ChatPage, Outcome, Posted } from './types.ts';

export type TextParser = (text: string) => Outcome<unknown>;

export function toolText(result: unknown): Outcome<string> {
  const content = propertyOf(result, 'content', isArray) ?? [];
  const text = content.flatMap((part) => propertyOf(part, 'text', isString) ?? []).join('');
  if (propertyOf(result, 'isError', isBoolean) === true) {
    return failed(text === '' ? 'the chat refused the call' : text);
  }
  return text === '' ? failed('the chat answered with no text') : done(text);
}

function entryOf(value: unknown): readonly ChatEntry[] {
  const seq = propertyOf(value, 'seq', isNumber);
  const messageId = propertyOf(value, 'messageId', isString);
  const kind = propertyOf(value, 'kind', isString);
  if (seq === undefined || messageId === undefined || kind === undefined) return [];
  return [
    {
      seq,
      messageId,
      kind,
      authorId: propertyOf(value, 'authorId', isString),
      text: propertyOf(value, 'text', isString) ?? '',
    },
  ];
}

export function pageOf(result: unknown, parse: TextParser): Outcome<ChatPage> {
  const text = toolText(result);
  if (text.kind !== 'ok') return text;
  const parsed = parse(text.value);
  if (parsed.kind !== 'ok') return parsed;
  const entries = propertyOf(parsed.value, 'entries', isArray);
  if (entries === undefined) return failed('the chat answered with no entries');
  return done({
    entries: entries.flatMap(entryOf),
    more: propertyOf(parsed.value, 'more', isBoolean) === true,
  });
}

export function madeOf(result: unknown, parse: TextParser): Outcome<unknown> {
  const text = toolText(result);
  return text.kind === 'ok' ? parse(text.value) : text;
}

export function listOf(result: unknown, parse: TextParser): Outcome<readonly unknown[]> {
  const text = toolText(result);
  if (text.kind !== 'ok') return text;
  const parsed = parse(text.value);
  if (parsed.kind !== 'ok') return parsed;
  return isArray(parsed.value) ? done(parsed.value) : failed('the chat answered with no list');
}

export function postedOf(result: unknown, parse: TextParser): Outcome<Posted> {
  const text = toolText(result);
  if (text.kind !== 'ok') return text;
  const parsed = parse(text.value);
  if (parsed.kind !== 'ok') return parsed;
  const messageId = propertyOf(parsed.value, 'messageId', isString);
  if (messageId === undefined) return failed('the chat answered with no message id');
  return done({
    messageId,
    askedAgent: propertyOf(parsed.value, 'askedAgent', isBoolean) === true,
  });
}

export function rpcResult(body: string, id: number, parse: TextParser): Outcome<unknown> {
  const lines = body.split('\n').filter((line) => line.startsWith('data:'));
  const texts = lines.length === 0 ? [body] : lines.map((line) => line.slice('data:'.length));
  const replies = texts.flatMap((text) => {
    const parsed = parse(text.trim());
    return parsed.kind === 'ok' && isRecord(parsed.value) ? [parsed.value] : [];
  });
  const reply = replies.find((value) => value['id'] === id);
  if (reply === undefined) return failed('the chat sent no reply to the call');
  const message = propertyOf(reply['error'], 'message', isString);
  if (reply['error'] !== undefined) return failed(message ?? 'the chat answered with an error');
  return done(reply['result']);
}
