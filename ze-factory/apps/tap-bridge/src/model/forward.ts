import { FORWARD_MAX, MENTION, OWN_KEPT } from '../config.ts';
import type { BridgeState, ChatEntry } from './types.ts';

export interface Forwarded {
  readonly texts: readonly string[];
  readonly dropped: number;
  readonly state: BridgeState;
}

const NEWLINE = 10;
const TAB = 9;
const FIRST_PRINTABLE = 32;
const DELETE = 127;
const LAST_CONTROL = 159;
const LINE_SEPARATOR = 8232;
const PARAGRAPH_SEPARATOR = 8233;
const BYTE_ORDER_MARK = 65_279;
const UNSAFE_POINTS: readonly number[] = Object.freeze([
  LINE_SEPARATOR,
  PARAGRAPH_SEPARATOR,
  BYTE_ORDER_MARK,
]);

function isSafe(point: number): boolean {
  if (point === NEWLINE || point === TAB) return true;
  if (point < FIRST_PRINTABLE) return false;
  if (point >= DELETE && point <= LAST_CONTROL) return false;
  return !UNSAFE_POINTS.includes(point);
}

export function terminalText(text: string): string {
  const kept: string[] = [];
  for (const char of text) {
    if (isSafe(char.codePointAt(0) ?? 0)) kept.push(char);
  }
  const cleaned = kept.join('').trim().replace(MENTION, '').trim();
  return cleaned.length > FORWARD_MAX ? cleaned.slice(0, FORWARD_MAX) : cleaned;
}

function newestSeq(entries: readonly ChatEntry[], after: number): number {
  return Math.max(after, ...entries.map((entry) => entry.seq));
}

export function primed(entries: readonly ChatEntry[], state: BridgeState): BridgeState {
  return { ...state, after: newestSeq(entries, state.after ?? 0) };
}

export function forwardOf(
  entries: readonly ChatEntry[],
  state: BridgeState,
  owner: string,
): Forwarded {
  const after = state.after ?? 0;
  const fresh = entries.filter((entry) => entry.seq > after && entry.kind === 'message');
  const foreign = fresh.filter((entry) => !state.own.includes(entry.messageId));
  const fromOwner = owner === '' ? [] : foreign.filter((entry) => entry.authorId === owner);
  const texts = fromOwner.map((entry) => terminalText(entry.text)).filter((text) => text !== '');
  return {
    texts,
    dropped: foreign.length - fromOwner.length,
    state: { ...state, after: newestSeq(entries, after) },
  };
}

export function withOwn(state: BridgeState, messageId: string): BridgeState {
  return { ...state, own: [...state.own, messageId].slice(-OWN_KEPT) };
}

export function partsOf(text: string, size: number): readonly string[] {
  const trimmed = text.trim();
  if (trimmed === '' || size < 1) return [];
  const count = Math.ceil(trimmed.length / size);
  return Array.from({ length: count }, (_unused, index) =>
    trimmed.slice(index * size, (index + 1) * size),
  );
}

export function blocksOf(text: string, size: number): readonly string[] {
  const blocks: string[] = [];
  let current = '';
  for (const line of text.trim().split('\n')) {
    const next = current === '' ? line : `${current}\n${line}`;
    if (next.length <= size) {
      current = next;
      continue;
    }
    blocks.push(...partsOf(current, size));
    current = line.length <= size ? line : '';
    if (line.length > size) blocks.push(...partsOf(line, size));
  }
  return [...blocks, ...partsOf(current, size)];
}
