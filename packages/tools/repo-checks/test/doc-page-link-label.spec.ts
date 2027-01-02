import { describe, expect, it } from '@rstest/core';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readPageSpecs } from '../../../../tools/scripts/doc-pages-exports.ts';
import { renderPage } from '../../../../tools/scripts/doc-pages-render.ts';

function summaryLineOf(summary: string): string | undefined {
  const folder = mkdtempSync(path.join(tmpdir(), 'doc-page-link-label-'));
  try {
    const entry = path.join(folder, 'index.ts');
    const source = `/** ${summary} */\nexport function run(): void {}\nexport const add = 1;\n`;
    writeFileSync(entry, source);
    const specs = readPageSpecs(folder, entry).specs.filter((spec) => spec.name === 'run');
    return renderPage({ fileName: 'run.md', title: 'run', specs }).split('\n')[2];
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

describe('an inline link with a label in a doc page summary', () => {
  it.each([
    'Gives {@link add | the sum} back.',
    'Gives {@link add|the sum} back.',
    'Gives {@link add the sum} back.',
    'Gives {@linkcode add | the sum} back.',
    'Gives {@linkplain add | the sum} back.',
  ])('[DLK-01] a name that resolves shows after its label as inline code: %s', (summary) => {
    expect(summaryLineOf(summary)).toBe('Gives the sum (`add`) back.');
  });

  it.each([
    ['Gives {@link Missing | the sum} back.', 'Gives the sum (`Missing`) back.'],
    ['Gives {@link Missing the sum} back.', 'Gives the sum (`Missing`) back.'],
    ['See {@link https://a.test/b | the guide}.', 'See the guide (`https://a.test/b`).'],
  ])(
    '[DLK-02] a name that does not resolve shows after its label as inline code: %s',
    (summary, line) => {
      expect(summaryLineOf(summary)).toBe(line);
    },
  );

  it('[DLK-03] a call shows after its label with its parentheses', () => {
    expect(summaryLineOf('Gives {@link add() | the sum}.')).toBe('Gives the sum (`add()`).');
  });

  it('[DLK-04] markup in a label shows as text', () => {
    expect(summaryLineOf('Gives {@link add | a `<b>` and <b>}.')).toBe(
      'Gives a `<b>` and \\<b> (`add`).',
    );
  });

  it('[DLK-05] a labelled link inside a code span stays as text with a bar', () => {
    expect(summaryLineOf('Shows `{@link add|the sum}` here.')).toBe(
      'Shows `{@link add | the sum}` here.',
    );
  });

  it('[DLK-06] a name that holds a space stays as text with a bar before its label', () => {
    expect(summaryLineOf('Gives {@link Map<K, V>|the table}.')).toBe(
      'Gives {@link Map\\<K, V> | the table}.',
    );
  });

  it.each(['Gives {@link add} back.', 'Gives {@link add | } back.'])(
    '[DLK-07] [regression] a link with no label shows its name as inline code: %s',
    (summary) => {
      expect(summaryLineOf(summary)).toBe('Gives `add` back.');
    },
  );
});
