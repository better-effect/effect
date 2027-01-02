import { describe, expect, it } from '@rstest/core';
import { renderPage } from '../../../../tools/scripts/doc-pages-render.ts';

function summaryLineOf(summary: string): string | undefined {
  const spec = { name: 'run', kind: 'function', typeOnly: false, summary, signature: [] } as const;
  return renderPage({ fileName: 'run.md', title: 'run', specs: [spec] }).split('\n')[2];
}

describe('inline markup in a doc page summary', () => {
  it.each([
    ['Gives a Promise<T> back.', 'Gives a Promise\\<T> back.'],
    ['Ends with </div> here.', 'Ends with \\</div> here.'],
    ['Holds <!-- a note --> here.', 'Holds \\<!-- a note --> here.'],
    ['Starts with <?xml?> here.', 'Starts with \\<?xml?> here.'],
  ])('[DSE-01] a tag-like angle bracket shows as text: %s', (summary, line) => {
    expect(summaryLineOf(summary)).toBe(line);
  });

  it.each(['link', 'linkcode', 'linkplain'])(
    '[DSE-02] an inline %s tag shows its name as inline code',
    (tag) => {
      expect(summaryLineOf(`Calls {@${tag} run} once.`)).toBe('Calls `run` once.');
    },
  );

  it.each([
    'Gives `Promise<T>` back.',
    'Gives ``a`<b>`` back.',
    'Shows `{@link run}` as it is.',
    'Is true when a < b.',
    'Gives Promise\\<T> back.',
  ])('[DSE-03] [regression] text that is safe already stays unchanged: %s', (summary) => {
    expect(summaryLineOf(summary)).toBe(summary);
  });

  it.each([
    ['Uses ` and Promise<T>.', 'Uses \\` and Promise\\<T>.'],
    ['Uses `` and ` and <b>.', 'Uses \\`\\` and \\` and \\<b>.'],
  ])('[DSE-04] a backtick run with no partner shows as text: %s', (summary, line) => {
    expect(summaryLineOf(summary)).toBe(line);
  });

  it('[DSE-05] an angle bracket after an escaped backslash is escaped', () => {
    expect(summaryLineOf('Uses \\\\<b> here.')).toBe('Uses \\\\\\<b> here.');
  });

  it('[DSE-06] two links with nothing between them show as two code spans', () => {
    expect(summaryLineOf('Calls {@link one}{@link two}.')).toBe('Calls `one` `two`.');
  });

  it('[DSE-07] a link with a space before its closing brace shows its name as inline code', () => {
    expect(summaryLineOf('Calls {@link Missing } once.')).toBe('Calls `Missing` once.');
  });
});
