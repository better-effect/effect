import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

import { parseVocabulary } from '../vocabulary-parse.ts';
import { checkG4, renderTable } from '../vocabulary-table.ts';
import {
  DURATION,
  DURATION_NAME,
  MCP_ERROR,
  RUN_OPTIONS,
  TABLE,
  vocabularyOf,
  checkRoot,
  entry,
  run,
  useVocabularyFixtures,
} from './support/vocabulary-check.ts';
import type { Entry } from './support/vocabulary-check.ts';

const TABLE_HEADER = '| Meaning | Name | Banned | Where | Decision |';
const TWO: readonly Entry[] = [RUN_OPTIONS, { ...MCP_ERROR, context: 'a | b' }];
const BOOTSTRAP = `notice: G4 has no "### Vocabulary table" yet: paste ${TABLE} into Drive G4 (#829)`;
const MIRRORS = 'notice: G4 mirrors the vocabulary table: set g4Table to "active" (#829)';
const REQUIRED = 'G4 has no "### Vocabulary table": it is required once g4Table is "active"';

type G4Setting = 'pending' | 'active';
type G4State = 'absent' | 'same' | 'differs';

const G4_CASES: readonly (readonly [G4Setting, G4State, number, string])[] = [
  ['pending', 'absent', 0, BOOTSTRAP],
  ['pending', 'same', 0, MIRRORS],
  ['pending', 'differs', 1, ''],
  ['active', 'absent', 1, REQUIRED],
  ['active', 'same', 0, ''],
  ['active', 'differs', 1, ''],
];

useVocabularyFixtures();

function rows(text: string): readonly (readonly string[])[] {
  return text
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) =>
      line
        .split(/(?<!\\)\|/u)
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
}

function glossary(table: string, cells: (line: string) => string): string {
  const lines = table.split('\n').filter((line) => line.startsWith('|'));
  return `# Glossary\n\n## Vocabulary\n\n### Vocabulary table\n\n${lines.map(cells).join('\n')}\n`;
}

const spaced = (line: string): string => line.replaceAll(' | ', '   |   ');
const changed = (line: string): string => line.replace('RunOptions', 'RunSettings');

const HEADING = '### Vocabulary table';
const TABLE_TEXT = renderTable(parseVocabulary(vocabularyOf(TWO)));
const ROWS: readonly string[] = TABLE_TEXT.split('\n').filter((line) => line.startsWith('|'));
const TICKS = '```';

type Probe = readonly [string, G4State, readonly string[]];

const SECTIONS: readonly Probe[] = [
  ['a heading of the same level', 'differs', ['### Other']],
  ['a heading of a higher level', 'differs', ['text', '', '## Other']],
  ['a deeper subheading', 'same', ['#### Part']],
  ['a heading indented by three spaces', 'differs', ['   ### Other']],
  ['a heading text indented by four spaces', 'same', ['    ### Other']],
  ['a fenced example with a heading', 'same', [TICKS, '### Example', TICKS]],
  ['a fenced example with a pipe line', 'same', [TICKS, '| x |', TICKS]],
];

const RULES: readonly Probe[] = [
  ['two thematic breaks', 'same', ['---', '---']],
  ['a comment and a break', 'same', ['<!-- note -->', '---']],
  ['a list continuation and a break', 'same', ['- item', 'text', '---']],
  ['a quote continuation and a break', 'same', ['> quote', 'text', '---']],
  ['a one-line setext heading with dashes', 'differs', ['Other', '---']],
  ['a one-line setext heading with equals signs', 'differs', ['Other', '===']],
  ['a two-line setext heading with dashes', 'differs', ['Other', 'part', '---']],
  ['a two-line setext heading with equals signs', 'differs', ['Other', 'part', '===']],
  ['a setext heading after a break', 'differs', ['***', 'Other', '---']],
  ['a setext heading after a level-4 heading', 'differs', ['#### Part', 'Other', '===']],
];

const TABLES: readonly Probe[] = [
  ['in a backtick fence', 'differs', [TICKS, ...ROWS, TICKS]],
  ['in a tilde fence', 'differs', ['~~~', ...ROWS, '~~~']],
  ['indented by four spaces', 'differs', ROWS.map((line) => `    ${line}`)],
  ['indented by three spaces', 'same', ROWS.map((line) => `   ${line}`)],
];

const BEFORE: readonly Probe[] = [
  ['an indented code block', 'same', ['    - example', '      <!-- literal']],
  ['an unclosed fence in a list item', 'same', ['- item', `  ${TICKS}`, '  code']],
  ['an unclosed comment in a list item', 'same', ['- item', '  <!-- open', '  hidden']],
];

const HIDDEN: readonly Probe[] = [
  ['a comment under a list item', 'absent', ['- item', '  <!--', `  ${HEADING}`, '  -->']],
  [
    'a comment under a nested list item',
    'absent',
    ['- outer', '  - inner', '    <!--', `    ${HEADING}`, '    -->'],
  ],
  ['a fence', 'absent', [TICKS, HEADING, TICKS]],
];

function page(lines: readonly string[]): string {
  return ['# Glossary', '', ...lines, ''].join('\n');
}

describe('table', () => {
  it('[V-20] the vocabulary renders as one table (valid)', () => {
    const none = entry('x', undefined, { banned: [] });
    const text = renderTable(
      parseVocabulary(vocabularyOf([{ ...DURATION, meaning: 'a | b' }, MCP_ERROR, none])),
    );
    const [header, , duration, review, empty, ...rest] = rows(text);

    expect(text.split('\n')[0]).toMatch(/generated/iu);
    expect(header).toEqual(rows(TABLE_HEADER)[0]);
    expect(rest).toEqual([]);
    expect(duration?.[0]).toBe('a \\| b');
    expect(duration?.[1]).toContain(DURATION_NAME);
    expect(duration?.[2]).toContain('timeoutMs');
    expect(duration?.[2]).toContain('Seconds');
    expect(duration?.[3]).toContain('member');
    expect(duration?.[3]).toContain('param');
    expect(duration?.[4]).toContain('DL-168');
    expect(review?.[3]).toContain('review only');
    expect(empty?.[2]).toContain('none');
  });

  it('[V-21] a stale table fails until it is written again (invalid and valid)', async () => {
    const vocabulary = vocabularyOf([RUN_OPTIONS]);
    const root = checkRoot({ vocabulary, table: 'old\n' });

    const stale = await run(root);
    expect(stale.code).toBe(1);
    expect(stale.err).toContain(
      `${TABLE} is stale: run node tools/scripts/vocabulary-check.ts --write`,
    );
    await run(root, ['--write']);
    expect(readFileSync(path.join(root, TABLE), 'utf8')).toBe(
      renderTable(parseVocabulary(vocabulary)),
    );
    expect((await run(root)).code).toBe(0);
  });

  for (const [setting, state, code, message] of G4_CASES) {
    it(`[V-22] g4Table ${setting} with the glossary table ${state} (valid and invalid)`, async () => {
      const vocabulary = vocabularyOf(TWO, { g4Table: setting });
      const table = renderTable(parseVocabulary(vocabulary));
      const g4 = {
        absent: '# Glossary\n\n## Vocabulary\n',
        same: glossary(table, spaced),
        differs: glossary(table, changed),
      }[state];

      expect(checkG4(g4, table)).toBe(state);
      const done = await run(checkRoot({ vocabulary, g4 }));
      expect(done.code).toBe(code);
      expect(`${done.out}\n${done.err}`).toContain(message);
      if (code === 0 && message === '') expect(done.out).not.toContain('notice: G4');
    });
  }

  for (const [title, expected, lines] of SECTIONS) {
    it(`[V-1239-8] [regression] ${title} between the glossary heading and the table gives ${expected} (valid and invalid)`, () => {
      expect(checkG4(page([HEADING, '', ...lines, '', ...ROWS]), TABLE_TEXT)).toBe(expected);
    });
  }

  for (const [title, expected, lines] of RULES) {
    it(`[V-1239-9] [regression] ${title} between the glossary heading and the table gives ${expected} (valid and invalid)`, () => {
      expect(checkG4(page([HEADING, '', ...lines, '', ...ROWS]), TABLE_TEXT)).toBe(expected);
    });
  }

  for (const [title, expected, lines] of TABLES) {
    it(`[V-1239-10] [regression] a glossary table that stands only ${title} gives ${expected} (valid and invalid)`, () => {
      expect(checkG4(page([HEADING, '', ...lines]), TABLE_TEXT)).toBe(expected);
    });
  }

  for (const [title, expected, lines] of BEFORE) {
    it(`[V-1239-11] [regression] a glossary heading after ${title} gives ${expected} (valid)`, () => {
      expect(checkG4(page([...lines, '', HEADING, '', ...ROWS]), TABLE_TEXT)).toBe(expected);
    });
  }

  for (const [title, expected, lines] of HIDDEN) {
    it(`[V-1239-12] [regression] a glossary heading only inside ${title} gives ${expected} (invalid)`, () => {
      expect(checkG4(page([...lines, '', ...ROWS]), TABLE_TEXT)).toBe(expected);
    });
  }
});
