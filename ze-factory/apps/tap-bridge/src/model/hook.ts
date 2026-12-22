import { isArray, isString, propertyOf } from '@better-effect/kernel/guards';
import { done, failed } from './types.ts';
import type { Outcome } from './types.ts';
import type { TextParser } from './chat-decode.ts';

export interface HookEvent {
  readonly session: string;
  readonly reply: string | undefined;
  readonly transcript: string | undefined;
}

const TRANSCRIPT_END = '.jsonl';
const SAFE_SESSION: Readonly<RegExp> = Object.freeze(/^[A-Za-z0-9-]{1,64}$/u);

export function hookEventOf(text: string, parse: TextParser): Outcome<HookEvent> {
  const parsed = parse(text);
  if (parsed.kind !== 'ok') return failed('the hook input is not JSON');
  const session = propertyOf(parsed.value, 'session_id', isString);
  if (session === undefined || !SAFE_SESSION.test(session)) {
    return failed('the hook input names no session');
  }
  const transcript = propertyOf(parsed.value, 'transcript_path', isString);
  return done({
    session,
    reply: propertyOf(parsed.value, 'last_assistant_message', isString),
    transcript: transcript?.endsWith(TRANSCRIPT_END) === true ? transcript : undefined,
  });
}

function textOf(line: string, parse: TextParser): string | undefined {
  const parsed = parse(line);
  if (parsed.kind !== 'ok' || propertyOf(parsed.value, 'type', isString) !== 'assistant') {
    return undefined;
  }
  const message = propertyOf(parsed.value, 'message', (value): value is object => value !== null);
  const content = propertyOf(message, 'content', isArray) ?? [];
  const texts = content.flatMap((part) =>
    propertyOf(part, 'type', isString) === 'text' ? (propertyOf(part, 'text', isString) ?? []) : [],
  );
  return texts.length === 0 ? undefined : texts.join('\n');
}

export function lastReplyOf(transcript: string, parse: TextParser): string | undefined {
  const lines = transcript.split('\n').filter((line) => line.trim() !== '');
  return lines.flatMap((line) => textOf(line, parse) ?? []).at(-1);
}

export function spoolName(now: number, session: string): string {
  return `${String(now).padStart(15, '0')}-${session}.json`;
}
