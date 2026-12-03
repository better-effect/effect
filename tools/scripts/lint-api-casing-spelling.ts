// How `lint:api/casing` (PC-063) writes a name as on the platform: PascalCase, camelCase and the
// initialisms in capitals, except where they start a camelCase name.

/** The words the platform writes in capitals. */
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

/** The initialisms that are read with a plural `s`; `https` is a word of its own, not two of HTTP. */
export const PLURAL_INITIALISMS: ReadonlySet<string> = new Set(['id', 'rpc', 'sdk', 'url']);

/** A name in PascalCase, without its leading `$`. */
export const PASCAL_CASE: RegExp = /^[A-Z][A-Za-z0-9]*$/;

/** A name in camelCase, without its leading `$`. */
export const CAMEL_CASE: RegExp = /^[a-z][A-Za-z0-9]*$/;

/** A named constant, as the platform spells one. */
export const UPPER_SNAKE_CASE: RegExp = /^\$?[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;

/** The words of a name: a plural initialism, capitals before a word, a word, capitals, digits. */
const WORDS = /[A-Z]{2,}s(?![a-z])|[A-Z]+(?=[A-Z][a-z])|[A-Z]?[a-z]+|[A-Z]+|[0-9]+/g;

const STARTS_CAPITAL = /^\$?[A-Z]/;
const SIGIL = '$';
const PLURAL = 's';

export type Style = 'pascal' | 'camel';

/** The forms a name may take. */
export interface Casing {
  /** The wanted style. */
  readonly style: Style;
  /** The name may be UPPER_SNAKE instead. */
  readonly constant: boolean;
  /** The name stands for something constructed with `new`, so it may be PascalCase instead. */
  readonly constructible: boolean;
}

/** What the words of one name are written with. */
interface Spelling {
  readonly style: Style;
  /** The name already has the wanted style, so a word that is no initialism stays as written. */
  readonly styled: boolean;
  /** The name is all capitals, so a recased word is lowered first. */
  readonly shouting: boolean;
}

/** The initialism a word stands for, written as it is inside a name; none for any other word. */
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

/** The name in the wanted style, its initialisms as on the platform; a leading `$` is kept. */
export function spell(name: string, style: Style): string {
  const sigil = name.startsWith(SIGIL) ? SIGIL : '';
  const body = name.slice(sigil.length);
  const spelling: Spelling = {
    style,
    styled: (style === 'pascal' ? PASCAL_CASE : CAMEL_CASE).test(body),
    shouting: body === body.toUpperCase(),
  };
  const words = body.match(WORDS) ?? [];
  return `${sigil}${words.map((word, index) => spellWord(word, index, spelling)).join('')}`;
}

/** The spelling to write instead of `name`, or nothing when the name is cased as it may be. */
export function casingFix(name: string, casing: Casing): string | undefined {
  if (casing.constant && UPPER_SNAKE_CASE.test(name)) return undefined;
  const constructed = casing.constructible && STARTS_CAPITAL.test(name);
  const fixed = spell(name, constructed ? 'pascal' : casing.style);
  return fixed === name ? undefined : fixed;
}
