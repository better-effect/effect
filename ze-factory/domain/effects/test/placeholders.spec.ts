import { describe, expect, it } from '@rstest/core';
import { resolvePlaceholders } from '../src/effect-placeholders.ts';
import type { LedgerRefs } from '../src/effect-placeholders.ts';

const REFS: LedgerRefs = {
  issues: new Map([
    ['f1', 4101],
    ['follow-up', 4102],
  ]),
  urls: new Map([[3, 'https://example.test/c/3']]),
};

describe('effect placeholders: unit tests generated from this BDD description: Given the issue numbers and the comment urls that earlier effects of the same result made, When a body names them as {{issue:key}} or {{url:index}}, Then each name is replaced by #number or by the url, a body with no name is the same text, and every name without a value is listed and nothing is replaced', () => {
  it('[PLH-01] replaces an issue key by #number and an effect index by its url, every time it occurs (valid)', () => {
    expect(
      resolvePlaceholders(
        'See {{issue:f1}}, {{issue:follow-up}}, {{url:3}} and {{issue:f1}}.',
        REFS,
      ),
    ).toStrictEqual({
      text: 'See #4101, #4102, https://example.test/c/3 and #4101.',
    });
  });

  it('[PLH-02] a body with no placeholder is the same text (valid)', () => {
    expect(resolvePlaceholders('Plain text with {braces} and #12.', REFS)).toStrictEqual({
      text: 'Plain text with {braces} and #12.',
    });
  });

  it('[PLH-03] a name without a value is listed in the order of the text, and no other name is replaced (invalid)', () => {
    expect(resolvePlaceholders('{{issue:nope}} {{issue:f1}} {{url:9}}', REFS)).toStrictEqual({
      unresolved: ['{{issue:nope}}', '{{url:9}}'],
    });
  });

  it('[PLH-04] an index that is no number, an unknown kind and an empty map are not values (exceptional)', () => {
    expect(resolvePlaceholders('{{url:abc}}', REFS)).toStrictEqual({ unresolved: ['{{url:abc}}'] });
    expect(resolvePlaceholders('{{file:f1}}', REFS)).toStrictEqual({ text: '{{file:f1}}' });
    const empty: LedgerRefs = { issues: new Map(), urls: new Map() };
    expect(resolvePlaceholders('{{issue:f1}}', empty)).toStrictEqual({
      unresolved: ['{{issue:f1}}'],
    });
  });
});
