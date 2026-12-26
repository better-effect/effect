import { stripVTControlCharacters } from 'node:util';

type Shape = readonly [string, Readonly<RegExp>];

const SHAPES: readonly Shape[] = Object.freeze([
  Object.freeze<Shape>([
    'a GitHub token',
    Object.freeze(/gh[pousr]_[A-Za-z0-9_.-]{16,}|github_pat_[A-Za-z0-9_]{16,}/u),
  ]),
  Object.freeze<Shape>(['an Anthropic key', Object.freeze(/sk-ant-[A-Za-z0-9_-]{8,}/u)]),
  Object.freeze<Shape>([
    'an API key with sk-',
    Object.freeze(/(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]{20,}/u),
  ]),
  Object.freeze<Shape>([
    'an AWS key id',
    Object.freeze(/(?<![A-Z0-9])(?:AKIA|ASIA|AROA|AIDA)[A-Z0-9]{16}(?![A-Z0-9])/u),
  ]),
  Object.freeze<Shape>(['a private key', Object.freeze(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY/u)]),
  Object.freeze<Shape>(['a bearer token', Object.freeze(/\bbearer\s+[A-Za-z0-9._~+/=-]{16,}/iu)]),
  Object.freeze<Shape>([
    'an authorization header',
    Object.freeze(/\bauthorization["'`]?\s*:\s*\S/iu),
  ]),
  Object.freeze<Shape>(['a JSON web token', Object.freeze(/eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/u)]),
  Object.freeze<Shape>([
    'a password in a URL',
    Object.freeze(/\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@"'`]*:[^\s/@"'`]+@/iu),
  ]),
  Object.freeze<Shape>([
    'a service token',
    Object.freeze(/npm_[A-Za-z0-9]{36}|xox[abeoprs]-[\w-]{10,}|glpat-[\w-]{16,}|AIza[\w-]{35}/u),
  ]),
]);
const ENTROPY_MIN = 3.5;
const WORD_BREAK: Readonly<RegExp> = Object.freeze(/[-_./]/u);
const PLAIN_WORD: Readonly<RegExp> = Object.freeze(/^(?:[A-Z]?[a-z]*|[A-Z]+|\d{1,4})$/u);
const READABLE_WORDS = 3;

export function plainText(text: string): string {
  return stripVTControlCharacters(text);
}

function assignedIn(text: string): readonly string[] {
  const assigned =
    /(?:token|secret|passw(?:or)?d|passphrase|credential|key)s?["'`]?\s*(?:[:=]|=>)\s*["'`]?([A-Za-z0-9+/_=.~-]{20,})(?![A-Za-z0-9+/_=.~(-])/giu;
  return Array.from(text.matchAll(assigned), ([, value = '']) => value);
}

function entropyOf(text: string): number {
  const counts = new Map<string, number>();
  for (const char of text) counts.set(char, (counts.get(char) ?? 0) + 1);
  let bits = 0;
  for (const count of counts.values()) {
    const share = count / text.length;
    bits -= share * Math.log2(share);
  }
  return bits;
}

function isReadable(value: string): boolean {
  const words = value.split(WORD_BREAK);
  return words.length >= READABLE_WORDS && words.every((word) => PLAIN_WORD.test(word));
}

function isRandom(value: string): boolean {
  if (isReadable(value)) return false;
  return /\d/u.test(value) && /[A-Za-z]/u.test(value) && entropyOf(value) >= ENTROPY_MIN;
}

export function secretShapeIn(text: string): string | undefined {
  const plain = plainText(text);
  const shape = SHAPES.find(([, pattern]) => pattern.test(plain))?.[0];
  if (shape !== undefined) return shape;
  return assignedIn(plain).some(isRandom) ? 'a random value of a secret name' : undefined;
}
