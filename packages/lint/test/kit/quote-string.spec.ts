import { describe, expect, it } from '@rstest/core';
import { asRecord } from '../../src/kit/ast.ts';
import { quoteString } from '../../src/kit/text.ts';
import { findAll, parse } from '../support/parse.ts';

/** The value of the string literal that `literal` is, read by the real parser. */
function parsedValue(literal: string): unknown {
  const [found] = findAll(
    parse(`const x = ${literal};`).program,
    (node) => asRecord(node)['type'] === 'Literal',
  );
  return found === undefined ? undefined : asRecord(found)['value'];
}

const TEXTS: readonly (readonly [string, string])[] = [
  ['plain', 'Boom'],
  ['single quote', "It's"],
  ['double quote', 'say "hi"'],
  ['backslash', 'a\\b'],
  ['line breaks', 'a\nb\rc'],
  ['tab', 'a\tb'],
  ['NUL', 'a\u0000b'],
  ['unit separator and DEL', '\u001f\u007f'],
  ['line and paragraph separators', 'a\u2028b\u2029c'],
  ['astral character', 'a\u{1f600}b'],
  ['lone surrogate', 'a\ud800b'],
  ['everything', 'it\'s "q" \\ \n \u2028'],
];

describe('quoteString', () => {
  it.each(TEXTS)('[T-1397] %s reads back as the same text from a single line', (_name, text) => {
    const literal = quoteString(text);
    expect(parsedValue(literal)).toBe(text);
    expect(literal).not.toMatch(/[\n\r\u2028\u2029]/u);
    expect(literal.startsWith("'")).toBe(true);
    expect(literal.endsWith("'")).toBe(true);
  });

  it('[T-1397] a plain text only gets the quotes', () => {
    expect(quoteString('Boom')).toBe("'Boom'");
    expect(quoteString('say "hi"')).toBe(`'say "hi"'`);
  });

  it('[T-1397] the empty text is two quotes (exceptional)', () => {
    expect(quoteString('')).toBe("''");
  });

  it('[T-1397] a NUL before a digit is not an octal-looking escape (exceptional)', () => {
    expect(quoteString('\u00001')).toBe("'\\u00001'");
  });

  it('[T-1397] the special characters are written with their escapes', () => {
    expect(quoteString("it's a\\b\n\u2028")).toBe("'it\\'s a\\\\b\\n\\u2028'");
  });
});
