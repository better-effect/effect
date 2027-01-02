import { describe, expect, it } from '@rstest/core';

import { parseVocabulary } from '../vocabulary-parse.ts';
import { checkG4, renderTable } from '../vocabulary-table.ts';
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

type ExpectedProbe = readonly [string, readonly string[], 'same' | 'absent'];

const EMPTY_ITEM_PROBES: readonly ExpectedProbe[] = [
  ['emptyLazy', ['- a', '-', 'lazy'], 'absent'],
  ['emptyLazyBlank', ['- a', '-', 'lazy', ''], 'absent'],
  ['emptyTrailingSpace', ['- a', '-  ', 'lazy'], 'absent'],
  ['emptyAfterParagraph', ['- a', 'b', '-', 'lazy'], 'absent'],
  ['emptyOtherBullet', ['- a', '*', 'lazy'], 'absent'],
  ['emptyWideOrdered', ['- a', '10.', '  x'], 'absent'],
  ['emptyThenBlank', ['- a', '-', '', '  b'], 'absent'],
  ['emptyFirstLine', ['-', '  text'], 'same'],
  ['emptyFirstLineBlank', ['-', '  text', ''], 'same'],
  ['emptyFirstLineTab', ['-\t', '  text'], 'same'],
];

const PIPE_PROBES: readonly ExpectedProbe[] = [
  ['pipeLazy', ['- a', '  | x |', 'lazy'], 'same'],
  ['pipeLazyBlank', ['- a', '  | x |', 'lazy', ''], 'same'],
  ['pipeItemLazy', ['- a', '- |x|', 'lazy'], 'same'],
  ['pipeHeaderOnly', ['- | x |', 'lazy'], 'same'],
  ['pipeCellCount', ['- | x | y |', '  | - |', 'lazy'], 'same'],
  ['pipeLazyDelimiter', ['- | x |', '| - |', 'lazy'], 'same'],
  ['pipeNestedItem', ['- a', '  x | y', '  - | -', 'lazy'], 'same'],
  ['tableBodyNoPipe', ['- | x |', '  | - |', '  y | z', 'lazy'], 'absent'],
  ['tableHeaderNoPipe', ['- a | b', '  --- | ---', 'lazy'], 'absent'],
];

const AGREES: readonly ExpectedProbe[] = [
  ['setextTop', ['text', '-'], 'absent'],
  ['emptyThenIndented', ['- a', '-', '  lazy'], 'same'],
  ['emptyBlankThenText', ['-', '', '  text'], 'absent'],
  ['emptyThenText', ['-', 'text'], 'absent'],
  ['emptyOrdered', ['1.', '   text'], 'absent'],
  ['emptyOrderedLazy', ['1. a', '2.', 'lazy'], 'absent'],
  ['emptyNested', ['- a', '  -', '  lazy'], 'same'],
  ['emptyNestedLazy', ['- a', '  -', 'lazy'], 'absent'],
  ['emptyNestedBlank', ['- a', '  -', '', '    c'], 'same'],
  ['emptyAfterNested', ['- a', '  - b', '  -', '    c'], 'same'],
  ['starInItem', ['- a', '  *', 'lazy'], 'same'],
  ['starInItemBlank', ['- a', '  *', 'lazy', ''], 'same'],
  ['orderedInItem', ['- a', '  1.', 'lazy'], 'same'],
  ['dashInItem', ['- a', '  -', 'lazy'], 'absent'],
  ['starAfterBlank', ['- a', '', 'b', '*', 'lazy'], 'absent'],
  ['tableInItem', ['- a', '  | x |', '  | - |', 'lazy'], 'absent'],
  ['tableBody', ['- | x |', '  | - |', '  | y |', 'lazy'], 'absent'],
  ['tableLazy', ['- | x |', '  | - |', 'lazy', ''], 'absent'],
  ['tableBodyRows', ['- | x |', '  | - |', '  | y |', '  | z', 'lazy'], 'absent'],
  ['pipeTop', ['| x |', 'lazy'], 'absent'],
  ['tableThenBlanks', ['- a', '  | x |', '  | - |', '', ''], 'same'],
  ['afterTableText', ['- | a |', '  | - |', 'text', ''], 'absent'],
  ['tableThenParagraph', ['- a', '', '  | x |', '  | - |', '', '  text', 'lazy'], 'same'],
];

const TAILS = [
  ['fence', FENCE],
  ['comment', '  <!--'],
] as const;

for (const [probe, lines, expected] of EMPTY_ITEM_PROBES) {
  for (const [tail, close] of TAILS) {
    it(`[VL-10] ${probe} with a ${tail} tail agrees with markdown-it (valid or invalid)`, () => {
      expect(state([...lines, close])).toBe(expected);
    });
  }
}

for (const [probe, lines, expected] of PIPE_PROBES) {
  for (const [tail, close] of TAILS) {
    it(`[VL-11] ${probe} with a ${tail} tail agrees with markdown-it (valid or invalid)`, () => {
      expect(state([...lines, close])).toBe(expected);
    });
  }
}

for (const [probe, lines, expected] of AGREES) {
  for (const [tail, close] of TAILS) {
    it(`[VL-12] [regression] ${probe} with a ${tail} tail stays unchanged (valid or invalid)`, () => {
      expect(state([...lines, close])).toBe(expected);
    });
  }
}

it('[VL-13] a changed table after a pipe line and lazy text is reported as differs (invalid)', () => {
  const changed = TABLE_TEXT.replace('RunOptions', 'RunSettings');

  expect(checkG4(glossary(['- a', '  | x |', 'lazy', FENCE], changed), TABLE_TEXT)).toBe('differs');
});

it('[VL-14] the active gate accepts a visible heading after an empty first item (valid)', async () => {
  const vocabulary = vocabularyOf([RUN_OPTIONS], { g4Table: 'active' });
  const table = renderTable(parseVocabulary(vocabulary));
  const done = await run(checkRoot({ vocabulary, g4: glossary(['-', '  text', FENCE], table) }));

  expect(done.code).toBe(0);
  expect(`${done.out}\n${done.err}`).not.toContain(REQUIRED);
});

it('[VL-14] the active gate reports a hidden heading after an empty lazy item (invalid)', async () => {
  const vocabulary = vocabularyOf([RUN_OPTIONS], { g4Table: 'active' });
  const table = renderTable(parseVocabulary(vocabulary));
  const done = await run(
    checkRoot({ vocabulary, g4: glossary(['- a', '-', 'lazy', FENCE], table) }),
  );

  expect(done.code).toBe(1);
  expect(`${done.out}\n${done.err}`).toContain(REQUIRED);
});
