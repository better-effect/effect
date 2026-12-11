export const INITIALISMS: ReadonlySet<string> = new Set([
  'ai',
  'http',
  'id',
  'json',
  'mcp',
  'rpc',
  'sdk',
  'sql',
  'url',
]);

export const PLURAL_INITIALISMS: ReadonlySet<string> = new Set(['id', 'rpc', 'sdk', 'url']);

export const PASCAL_CASE: RegExp = Object.freeze(/^[A-Z][A-Za-z0-9]*$/);

export const CAMEL_CASE: RegExp = Object.freeze(/^[a-z][A-Za-z0-9]*$/);

export const UPPER_SNAKE_CASE: RegExp = Object.freeze(/^\$?[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/);

const WORD_PATTERN = '[A-Z]{2,}s(?![a-z])|[A-Z]+(?=[A-Z][a-z])|[A-Z]?[a-z]+|[A-Z]+|[0-9]+';
const STARTS_CAPITAL = Object.freeze(/^\$?[A-Z]/);
const SIGIL = '$';
const PLURAL = 's';

export type Style = 'pascal' | 'camel';

export interface Casing {
  readonly style: Style;
  readonly constant: boolean;
  readonly constructible: boolean;
}

interface Spelling {
  readonly style: Style;
  readonly styled: boolean;
  readonly shouting: boolean;
}

function capitalsOf(low: string): string | undefined {
  if (INITIALISMS.has(low)) return low.toUpperCase();
  const singular = low.slice(0, -PLURAL.length);
  if (!low.endsWith(PLURAL) || !PLURAL_INITIALISMS.has(singular)) return undefined;
  return `${singular.toUpperCase()}${PLURAL}`;
}

function spellWord(word: string, index: number, spelling: Spelling): string {
  const low = word.toLowerCase();
  const opens = spelling.style === 'camel' && index === 0;
  const capitals = capitalsOf(low);
  if (capitals !== undefined) return opens ? low : capitals;
  if (spelling.styled) return word;
  if (opens) return low;
  const rest = spelling.shouting ? low : word;
  return `${rest.slice(0, 1).toUpperCase()}${rest.slice(1)}`;
}

export function spell(name: string, style: Style): string {
  const sigil = name.startsWith(SIGIL) ? SIGIL : '';
  const body = name.slice(sigil.length);
  const spelling: Spelling = {
    style,
    styled: (style === 'pascal' ? PASCAL_CASE : CAMEL_CASE).test(body),
    shouting: body === body.toUpperCase(),
  };
  const words = body.match(new RegExp(WORD_PATTERN, 'g')) ?? [];
  return `${sigil}${words.map((word, index) => spellWord(word, index, spelling)).join('')}`;
}

export function casingFix(name: string, casing: Casing): string | undefined {
  if (casing.constant && UPPER_SNAKE_CASE.test(name)) return undefined;
  const constructed = casing.constructible && STARTS_CAPITAL.test(name);
  const fixed = spell(name, constructed ? 'pascal' : casing.style);
  return fixed === name ? undefined : fixed;
}
