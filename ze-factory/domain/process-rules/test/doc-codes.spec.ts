import { describe, expect, it } from '@rstest/core';
import { realText } from '@better-effect/zf-testkit';
import { codeText, docCodesOf, markerLookup, resolveCodes, spanOf } from '../src/doc-codes.ts';
import { markerTextsOf } from '../src/markers.ts';
import { allowedMarkersOf } from '../src/transition-rows.ts';
import { WORK_STATE_NAMES } from '@better-effect/zf-model';

describe('doc-codes: unit tests generated from this BDD description: Given a line of a process file with codes, When its codes are read and resolved, Then each code gives its tag, file and key (DCO-01), a known code becomes its value and an unknown code stays (DCO-02), a marker code becomes the first text in backticks of its row (DCO-03), and the real marker list holds a text for each marker that a state allows (DCO-04)', () => {
  it('[DCO-01] reads each code of a line, in order, and none from plain text or a broken tag (valid, invalid)', () => {
    const text = 'Post <fact>tracker.markers:plan-gap</fact>, then <action>vcs:log</action>.';
    expect(docCodesOf(text)).toStrictEqual([
      { tag: 'fact', file: 'tracker.markers', key: 'plan-gap' },
      { tag: 'action', file: 'vcs', key: 'log' },
    ]);
    expect(docCodesOf(text).map(codeText)).toStrictEqual([
      '<fact>tracker.markers:plan-gap</fact>',
      '<action>vcs:log</action>',
    ]);
    expect(docCodesOf('plain')).toStrictEqual([]);
    expect(docCodesOf('<fact>limits:a</action>')).toStrictEqual([]);
  });

  it('[DCO-02] replaces a known code each time, keeps an unknown code, and takes a dollar sign as text (valid, exceptional)', () => {
    const lookup = (code: { readonly key: string }): string | undefined =>
      code.key === 'a' ? '$& 5' : undefined;
    expect(
      resolveCodes('<fact>limits:a</fact> <fact>limits:b</fact> <fact>limits:a</fact>', lookup),
    ).toBe('$& 5 <fact>limits:b</fact> $& 5');
  });

  it('[DCO-03] a marker code becomes the first text in backticks of its row; a row with none, another file and an action stay (valid, invalid)', () => {
    const lookup = markerLookup(
      new Map([
        ['question', '`QUESTION`, or `## Q<n>:`'],
        ['bare', 'no text'],
      ]),
    );
    expect(resolveCodes('<fact>tracker.markers:question</fact>', lookup)).toBe('`QUESTION`');
    for (const text of [
      '<fact>tracker.markers:bare</fact>',
      '<fact>tracker.labels:question</fact>',
      '<action>tracker.markers:question</action>',
    ]) {
      expect(resolveCodes(text, lookup)).toBe(text);
    }
    expect(spanOf('no span')).toBeUndefined();
  });

  it('[DCO-04] the real marker list has a text for each marker that a state allows (valid)', () => {
    const texts = markerTextsOf(realText('common-knowledge', 'tracker', 'markers.md'));
    const missing = WORK_STATE_NAMES.flatMap((state) => allowedMarkersOf(state)).filter(
      (key) => key !== 'none' && spanOf(texts.get(key) ?? '') === undefined,
    );
    expect(missing).toStrictEqual([]);
  });
});
