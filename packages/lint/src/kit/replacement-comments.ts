import { passedSign, passedValue, passedWord, startOfText } from './slash-meaning.ts';
import type { SlashContext } from './slash-meaning.ts';

export interface ReadComments {
  readonly comments: readonly string[];
  readonly complete: boolean;
}

type Opening = 'block' | 'substitution';

const LINE_TERMINATOR = /[\n\r\u2028\u2029]/u.source;
const LINE_COMMENT = /\/\/[^\n\r\u2028\u2029]*/u.source;
const BLOCK_COMMENT = /\/\*[^*]*\*+(?:[^*/][^*]*\*+)*\//u.source;
const SINGLE_QUOTED = /'[^'\\\n\r]*(?:\\(?:\r\n|[\s\S])[^'\\\n\r]*)*'/u.source;
const DOUBLE_QUOTED = /"[^"\\\n\r]*(?:\\(?:\r\n|[\s\S])[^"\\\n\r]*)*"/u.source;
const UNREADABLE = /['"]|\/\*/u.source;
const SLASH = /\//u.source;
const MARK = /[`{}]/u.source;
const WORD = /\d[\p{ID_Continue}$.]*|[\p{ID_Continue}$#\u200c\u200d]+/u.source;
const SIGN = /=>|\+\+|--|\.\.\.|\S/u.source;
const REGULAR_EXPRESSION =
  /\/(?:[^\\/[\n\r\u2028\u2029]|\\[^\n\r\u2028\u2029]|\[(?:[^\\\]\n\r\u2028\u2029]|\\[^\n\r\u2028\u2029])*\])+\/[\p{ID_Continue}$]*/u
    .source;
const HOLDS_LINE_BREAK = Object.freeze(new RegExp(LINE_TERMINATOR, 'u'));

const NEXT_TOKEN: string = Object.freeze(
  [
    `(?<comment>${LINE_COMMENT}|${BLOCK_COMMENT})`,
    SINGLE_QUOTED,
    DOUBLE_QUOTED,
    `(?<stop>${UNREADABLE})`,
    `(?<slash>${SLASH})`,
    `(?<mark>${MARK})`,
    `(?<word>${WORD})`,
    `(?<sign>${SIGN})`,
  ].join('|'),
);

const TEMPLATE_CHUNK = /[^`\\$]*(?:(?:\\[\s\S]|\$(?!\{))[^`\\$]*)*(?<end>`|\$\{)/u.source;

const TRIVIA = `(?:\\s|${BLOCK_COMMENT}|${LINE_COMMENT}${LINE_TERMINATOR})*`;
const CLOSING_SLASH = `<${TRIVIA}\\/(?![*/])`;
const SELF_CLOSING_SLASH = `(?<!\\*)\\/(?![*/])${TRIVIA}>`;
const MAY_HOLD_JSX = Object.freeze(new RegExp(`${CLOSING_SLASH}|${SELF_CLOSING_SLASH}`, 'u'));

interface Reading {
  readonly text: string;
  readonly open: Opening[];
  readonly end: number;
  readonly context: SlashContext;
}

type Step = Pick<Reading, 'end' | 'context'>;

function passedSlash({ text, end, context }: Reading, at: number): Step | undefined {
  if (context.next === 'regex') {
    const expression = new RegExp(REGULAR_EXPRESSION, 'uy');
    expression.lastIndex = at;
    if (!expression.test(text)) return undefined;
    return { end: expression.lastIndex, context: passedValue(context) };
  }
  const divides = context.next === 'division' && !HOLDS_LINE_BREAK.test(text.slice(end, at));
  return divides ? { end: at + 1, context: passedSign(context, '/') } : undefined;
}

function passedMark({ text, open, context }: Reading, at: number): Step | undefined {
  const end = afterMark(text, at, open);
  if (end === undefined) return undefined;
  const last = text.charAt(end - 1);
  return { end, context: last === '`' ? passedValue(context) : passedSign(context, last) };
}

function passedToken(reading: Reading, found: RegExpExecArray): Step | undefined {
  const { stop, slash, mark, word, sign } = { ...found.groups };
  const { context } = reading;
  const end = found.index + found[0].length;
  if (stop !== undefined) return undefined;
  if (slash !== undefined) return passedSlash(reading, found.index);
  if (mark !== undefined) return passedMark(reading, found.index);
  if (word !== undefined) return { end, context: passedWord(context, word) };
  if (sign !== undefined) return { end, context: passedSign(context, sign) };
  return { end, context: passedValue(context) };
}

function templateEnd(text: string, from: number, open: Opening[]): number | undefined {
  const chunk = new RegExp(TEMPLATE_CHUNK, 'uy');
  chunk.lastIndex = from;
  const found = chunk.exec(text);
  if (found === null) return undefined;
  if (found.groups?.['end'] === '${') open.push('substitution');
  return chunk.lastIndex;
}

function afterMark(text: string, at: number, open: Opening[]): number | undefined {
  const mark = text.charAt(at);
  const next = at + 1;
  if (mark === '{') {
    open.push('block');
    return next;
  }
  if (mark === '}' && open.pop() !== 'substitution') return next;
  return templateEnd(text, next, open);
}

export function endsInLineComment(text: string): boolean {
  const last = commentsIn(text).comments.at(-1);
  return last !== undefined && last.startsWith('//') && text.endsWith(last);
}

export function commentsIn(text: string): ReadComments {
  const comments: string[] = [];
  const unfinished: ReadComments = { comments, complete: false };
  if (MAY_HOLD_JSX.test(text)) return unfinished;
  const token = new RegExp(NEXT_TOKEN, 'gu');
  const open: Opening[] = [];
  let step: Step = { end: 0, context: startOfText() };
  for (let found = token.exec(text); found !== null; found = token.exec(text)) {
    const comment = found.groups?.['comment'];
    if (comment !== undefined) {
      comments.push(comment);
      continue;
    }
    const passed = passedToken({ text, open, ...step }, found);
    if (passed === undefined) return unfinished;
    step = passed;
    token.lastIndex = step.end;
  }
  return { comments, complete: !open.includes('substitution') };
}
