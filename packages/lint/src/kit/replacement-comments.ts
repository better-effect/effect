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
const UNREADABLE = /[/'"]/u.source;
const MARK = /[`{}]/u.source;

const NEXT_TOKEN: string = Object.freeze(
  [
    `(?<comment>${LINE_COMMENT}|${BLOCK_COMMENT})`,
    SINGLE_QUOTED,
    DOUBLE_QUOTED,
    `(?<stop>${UNREADABLE})`,
    `(?<mark>${MARK})`,
  ].join('|'),
);

const TEMPLATE_CHUNK = /[^`\\$]*(?:(?:\\[\s\S]|\$(?!\{))[^`\\$]*)*(?<end>`|\$\{)/u.source;

const TRIVIA = `(?:\\s|${BLOCK_COMMENT}|${LINE_COMMENT}${LINE_TERMINATOR})*`;
const CLOSING_SLASH = `<${TRIVIA}\\/(?![*/])`;
const SELF_CLOSING_SLASH = `(?<!\\*)\\/(?![*/])${TRIVIA}>`;
const MAY_HOLD_JSX = Object.freeze(new RegExp(`${CLOSING_SLASH}|${SELF_CLOSING_SLASH}`, 'u'));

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
  for (let found = token.exec(text); found !== null; found = token.exec(text)) {
    const groups = { ...found.groups };
    if (groups['stop'] !== undefined) return unfinished;
    if (groups['comment'] !== undefined) comments.push(groups['comment']);
    if (groups['mark'] === undefined) continue;
    const next = afterMark(text, found.index, open);
    if (next === undefined) return unfinished;
    token.lastIndex = next;
  }
  return { comments, complete: !open.includes('substitution') };
}
