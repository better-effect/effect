export type SlashMeaning = 'division' | 'regex' | 'unknown';

export interface SlashContext {
  readonly next: SlashMeaning;
  readonly last: string | undefined;
  readonly heads: SlashMeaning[];
}

const VALUE = '';
const PROPERTY_ACCESS = '.';
const FIRST_KEYWORD = 'first ';
const ASYNC_LOOP = 'for await';
const LOOP_WORDS: ReadonlySet<string | undefined> = new Set(['for', `${FIRST_KEYWORD}for`]);
const HEAD_WORDS: ReadonlySet<string> = new Set(['if', 'while', 'for', 'with']);
const REGEX_WORDS: ReadonlySet<string> = new Set([
  'return',
  'typeof',
  'instanceof',
  'in',
  'new',
  'delete',
  'void',
  'throw',
  'case',
  'do',
  'else',
  'default',
]);
const OPEN_WORDS: ReadonlySet<string> = new Set([
  ...HEAD_WORDS,
  'await',
  'yield',
  'of',
  'break',
  'continue',
  'debugger',
  'switch',
  'catch',
  'try',
  'finally',
  'const',
  'let',
  'var',
  'class',
  'extends',
  'function',
  'enum',
  'import',
  'export',
]);
const REGEX_SIGNS: readonly string[] = Object.freeze([
  '(',
  '[',
  '{',
  ',',
  ';',
  ':',
  '?',
  '=',
  '+',
  '-',
  '*',
  '/',
  '%',
  '&',
  '|',
  '^',
  '~',
  '<',
  '=>',
  '...',
]);
const SIGN_MEANINGS: ReadonlyMap<string, SlashMeaning> = new Map<string, SlashMeaning>([
  ...REGEX_SIGNS.map((sign): [string, SlashMeaning] => [sign, 'regex']),
  [']', 'division'],
]);

export function startOfText(): SlashContext {
  return { next: 'unknown', last: undefined, heads: [] };
}

export function passedValue({ heads }: SlashContext): SlashContext {
  return { next: 'division', last: VALUE, heads };
}

function meaningAfterWord(word: string): SlashMeaning {
  if (REGEX_WORDS.has(word)) return 'regex';
  return OPEN_WORDS.has(word) ? 'unknown' : 'division';
}

export function passedWord(context: SlashContext, word: string): SlashContext {
  const { last, heads } = context;
  if (last === PROPERTY_ACCESS) return passedValue(context);
  if (word === 'await' && LOOP_WORDS.has(last)) return { next: 'unknown', last: ASYNC_LOOP, heads };
  const next = meaningAfterWord(word);
  if (last === undefined && next !== 'division') {
    return { next: 'unknown', last: `${FIRST_KEYWORD}${word}`, heads };
  }
  return { next, last: word, heads };
}

function meaningAfterHead(last: string | undefined): SlashMeaning {
  if (last === undefined || last === ASYNC_LOOP || last.startsWith(FIRST_KEYWORD)) {
    return 'unknown';
  }
  return HEAD_WORDS.has(last) ? 'regex' : 'division';
}

function meaningAfterSign({ next, last, heads }: SlashContext, sign: string): SlashMeaning {
  if (sign === '(') heads.push(meaningAfterHead(last));
  if (sign === ')') return heads.pop() ?? 'unknown';
  if (sign === '!') return next === 'regex' ? 'regex' : 'unknown';
  return SIGN_MEANINGS.get(sign) ?? 'unknown';
}

export function passedSign(context: SlashContext, sign: string): SlashContext {
  return { next: meaningAfterSign(context, sign), last: sign, heads: context.heads };
}
