import { describe, expect, it } from '@rstest/core';

import { checkG4, parseVocabulary, renderTable } from '../vocabulary-check.ts';
import {
  RUN_OPTIONS,
  vocabularyOf,
  checkRoot,
  run,
  useVocabularyFixtures,
} from './support/vocabulary-check.ts';

const TABLE_TEXT = renderTable(parseVocabulary(vocabularyOf([RUN_OPTIONS])));
const REQUIRED = 'G4 has no "### Vocabulary table": it is required once g4Table is "active"';

const TICKS = '```';
const FENCE = `  ${TICKS}`;
const BASE: readonly string[] = ['- item', 'text', '', FENCE];

type Probe = readonly (readonly [string, readonly string[]])[];

const LAZY_FENCE: Probe = [
  ['base', BASE],
  ['baseNoBlank', ['- item', 'text', FENCE]],
  ['twoLazy', ['- item', 'text', 'more', '', FENCE]],
  ['lazyNumbered', ['1. item', 'text', '', `   ${TICKS}`]],
  ['lazyUnderIndented', ['- a', '  more', ' text', '', FENCE]],
  ['deepContinuation', ['- item', '      more', 'text', '', FENCE]],
  ['lazySetextMark', ['- item', '===', '', FENCE]],
  ['quoteInItem', ['- > q', 'text', '', FENCE]],
  ['starItem', ['* item', 'text', '', FENCE]],
  ['tilde', ['- item', 'text', '', '  ~~~']],
];

const ENDS_ITEM: Probe = [
  ['afterBlankNotLazy', ['- item', '', 'text', '', FENCE]],
  ['afterHeading', ['- # h', 'text', '', FENCE]],
  ['afterBreak', ['- item', '  ***', 'text', '', FENCE]],
  ['afterAtx', ['- item', '  # h', 'text', '', FENCE]],
  ['afterFence', ['- item', FENCE, '  x', FENCE, 'text', '', FENCE]],
  ['afterComment', ['- item', '  <!-- c -->', 'text', '', FENCE]],
  ['afterSetext', ['- item', '  ===', 'text', '', FENCE]],
  ['afterDashSetext', ['- item', '  --', 'text', '', FENCE]],
  ['afterTable', ['- | a |', '  | - |', 'text', '', FENCE]],
  ['afterCode', ['- item', '', '      code', 'text', '', FENCE]],
  ['lazyThenHeading', ['- item', '# h', '', FENCE]],
  ['lazyThenBreak', ['- item', '***', '', FENCE]],
  ['lazyThenQuote', ['- item', '> q', '', FENCE]],
  ['lazyThenFence', ['- item', TICKS, 'x', TICKS, '', FENCE]],
];

const UNCHANGED: readonly (readonly [string, readonly string[], 'same' | 'absent'])[] = [
  ['nested', ['- a', '  - b', '    text', '', `    ${TICKS}`], 'same'],
  ['nestedLazyOuter', ['- a', '  - b', 'text', '', `    ${TICKS}`], 'same'],
  ['tabFence', ['- item', 'text', '', `\t${TICKS}`], 'same'],
  ['fourSpaceCode', ['- item', 'text', '', `      ${TICKS}`], 'same'],
  ['commentClosed', ['- item', 'text', '', '  <!-- c -->'], 'same'],
  ['topLevelPara', ['text', 'more', '', FENCE], 'absent'],
];

function glossary(prefix: readonly string[], table: string): string {
  return ['# Glossary', '', '## Vocabulary', ...prefix, '### Vocabulary table', '', table].join(
    '\n',
  );
}

function state(prefix: readonly string[]): string {
  return checkG4(glossary(prefix, TABLE_TEXT), TABLE_TEXT);
}

useVocabularyFixtures();

describe('vocabulary check: lazy continuation lines', () => {
  for (const [probe, prefix] of LAZY_FENCE) {
    it(`[VL-1] a lazy line keeps the item open, so an indented fence does not hide the heading (${probe})`, () => {
      expect(state(prefix)).toBe('same');
    });
  }

  it('[VL-2] a lazy line keeps the item open, so an indented comment does not hide the heading (valid)', () => {
    expect(state(['- item', 'text', '', '  <!--'])).toBe('same');
  });

  it('[VL-3] a changed table after a lazy line and an indented fence is reported as differs (invalid)', () => {
    const changed = TABLE_TEXT.replace('RunOptions', 'RunSettings');
    expect(changed).not.toBe(TABLE_TEXT);
    expect(checkG4(glossary(BASE, changed), TABLE_TEXT)).toBe('differs');
  });

  it('[VL-4] a fence that follows the lazy line directly starts outside the item and hides the heading (invalid)', () => {
    expect(state(['- item', 'text', FENCE, 'x', FENCE])).toBe('absent');
  });

  for (const [probe, prefix] of ENDS_ITEM) {
    it(`[VL-5] [regression] ${probe} ends the item, so the indented fence hides the heading (invalid)`, () => {
      expect(state(prefix)).toBe('absent');
    });
  }

  for (const [probe, prefix, expected] of UNCHANGED) {
    it(`[VL-6] [regression] ${probe} is read as before (valid)`, () => {
      expect(state(prefix)).toBe(expected);
    });
  }

  it('[VL-7] the gate reads the heading after a lazy line when g4Table is active (valid)', async () => {
    const vocabulary = vocabularyOf([RUN_OPTIONS], { g4Table: 'active' });
    const table = renderTable(parseVocabulary(vocabulary));
    const done = await run(checkRoot({ vocabulary, g4: glossary(BASE, table) }));

    expect(done.code).toBe(0);
    expect(`${done.out}\n${done.err}`).not.toContain(REQUIRED);
  });

  it('[VL-8] [regression] the gate still fails when the heading is hidden in a fence and g4Table is active (invalid)', async () => {
    const vocabulary = vocabularyOf([RUN_OPTIONS], { g4Table: 'active' });
    const table = renderTable(parseVocabulary(vocabulary));
    const hidden = glossary(['- item', '', 'text', '', FENCE], table);
    const done = await run(checkRoot({ vocabulary, g4: hidden }));

    expect(done.code).toBe(1);
    expect(`${done.out}\n${done.err}`).toContain(REQUIRED);
  });

  it('[VL-9] [regression] an empty text and a text with no heading give absent (exceptional)', () => {
    expect(checkG4('', TABLE_TEXT)).toBe('absent');
    expect(checkG4('# Glossary\n\n## Vocabulary\n- item\ntext\n', TABLE_TEXT)).toBe('absent');
  });
});
