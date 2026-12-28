import { isArray, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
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

export function spoolName(now: number, session: string): string {
  return `${String(now).padStart(15, '0')}-${session}.json`;
}

export interface Turn {
  readonly text: string;
  readonly next: number;
}

interface Shown {
  readonly call: boolean;
  readonly text: string;
}

const CALL_MAX = 160;
const PLACE_KEYS: readonly string[] = Object.freeze(['owner', 'repo']);
const SERVER_PREFIX: Readonly<RegExp> = Object.freeze(/^mcp__[^_]+(?:_[^_]+)*__/u);

function callLine(part: unknown): string {
  const name = (propertyOf(part, 'name', isString) ?? 'tool').replace(SERVER_PREFIX, '');
  const input = propertyOf(part, 'input', isRecord) ?? {};
  const kept = Object.entries(input).filter(([key]) => !PLACE_KEYS.includes(key));
  const shown = kept.length === 0 ? '' : ` ${JSON.stringify(Object.fromEntries(kept))}`;
  const line = `${name}${shown}`.replaceAll('`', "'");
  return `- \`${line.length > CALL_MAX ? `${line.slice(0, CALL_MAX - 1)}…` : line}\``;
}

function shownOf(part: unknown): readonly Shown[] {
  const type = propertyOf(part, 'type', isString);
  const text = (propertyOf(part, 'text', isString) ?? '').trim();
  if (type === 'text') return text === '' ? [] : [{ call: false, text }];
  return type === 'tool_use' ? [{ call: true, text: callLine(part) }] : [];
}

function contentOf(value: unknown): unknown {
  const message = propertyOf(value, 'message', isRecord);
  return message?.['content'];
}

function isPrompt(value: unknown): boolean {
  if (propertyOf(value, 'type', isString) !== 'user') return false;
  const content = contentOf(value);
  if (isString(content)) return true;
  return isArray(content) && content.some((part) => propertyOf(part, 'type', isString) === 'text');
}

function joined(items: readonly Shown[]): string {
  return items
    .map((item, index) => {
      const before = items[index - 1];
      if (before === undefined) return item.text;
      return `${before.call && item.call ? '\n' : '\n\n'}${item.text}`;
    })
    .join('');
}

export function turnOf(transcript: string, parse: TextParser, from: number | undefined): Turn {
  const lines = transcript.split('\n');
  const whole = lines.length - 1;
  const values = lines.slice(0, whole).map((line) => {
    const parsed = parse(line);
    return parsed.kind === 'ok' ? parsed.value : undefined;
  });
  const prompt = values.findLastIndex((value) => isPrompt(value));
  const start = from === undefined || from > whole ? prompt + 1 : from;
  const items = values.slice(start).flatMap((value) => {
    if (propertyOf(value, 'type', isString) !== 'assistant') return [];
    if (propertyOf(value, 'isSidechain', (side): side is true => side === true)) return [];
    const content = contentOf(value);
    return isArray(content) ? content.flatMap((part) => shownOf(part)) : [];
  });
  return { text: joined(items), next: whole };
}

export function slimEvent(event: HookEvent): string {
  return JSON.stringify({
    session_id: event.session,
    last_assistant_message: event.reply,
    transcript_path: event.transcript,
  });
}
