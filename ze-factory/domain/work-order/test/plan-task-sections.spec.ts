import { describe, expect, it } from '@rstest/core';
import {
  isNotNeeded,
  needsProof,
  withBaseLine,
  withEmptySections,
} from '../src/plan-task-sections.ts';
import { EMPTY_SECTIONS_TITLE } from '../src/plan-task-text.ts';

const SHA = 'a'.repeat(40);

function planOf(files: readonly string[], rest = ''): string {
  const blocks = files.map((file) => `### ${file}\n\n- What: a change.\n`);
  return `# plan\n\n## How\n\n${blocks.join('\n')}${rest}`;
}

describe('unit tests generated from this BDD description: Given the body of a plan, When the director fills the sections that it owns, Then the file list decides which sections are empty and one base line stands first', () => {
  it('[PTS-01] a list of documents proves each table and the RED files empty (valid)', () => {
    const filled = withEmptySections(planOf(['docs/a.md', '`docs/b.mdx` (new)']));
    expect(filled.written).toStrictEqual([
      'Hostile input',
      'Input forms',
      'Near misses',
      'Interruptions',
      'Unconverted files',
      'RED files',
    ]);
    expect(filled.text).toContain(`## ${EMPTY_SECTIONS_TITLE}\n\n- Hostile input: none.`);
    expect(filled.text).toContain('- RED files: none.');
  });

  it('[PTS-02] tests and data prove only their own sections empty, and one source file proves none (valid)', () => {
    expect(
      withEmptySections(planOf(['packages/a/test/a.spec.ts', 'nx.json'])).written,
    ).toStrictEqual(['Hostile input', 'Input forms', 'Interruptions']);
    const code = planOf(['docs/a.md', 'packages/a/src/a.ts']);
    expect(withEmptySections(code)).toStrictEqual({ text: code, written: [] });
  });

  it('[PTS-03] a heading that names no single path, or no file block, proves nothing (invalid)', () => {
    for (const text of [planOf(['docs/a.md, docs/b.md']), '# plan\n', planOf([])]) {
      expect(withEmptySections(text)).toStrictEqual({ text, written: [] });
    }
  });

  it('[PTS-04] a section that the session wrote stays, and a second fill changes nothing (valid)', () => {
    const own = withEmptySections(planOf(['docs/a.md'], '\n## Near misses\n\nnone, a text.\n'));
    expect(own.written).not.toContain('Near misses');
    expect(withEmptySections(own.text)).toStrictEqual(own);
  });

  it('[PTS-05] a list that grew by a source file takes the filled section away (exceptional)', () => {
    const { text } = withEmptySections(planOf(['docs/a.md']));
    const grown = text.replace('### docs/a.md', '### packages/a/src/a.ts\n\n### docs/a.md');
    const again = withEmptySections(`${grown}\n## Later\n\nmore\n`);
    expect(again.written).toStrictEqual([]);
    expect(again.text).not.toContain(EMPTY_SECTIONS_TITLE);
    expect(again.text).toContain('## Later');
  });

  it('[PTS-06] the base line replaces each old one outside a fence (valid)', () => {
    const text = '**Base:** 1234567\n\n# plan\n\n- Base: 7654321\n\n```\nBase: 1111111\n```\n';
    expect(withBaseLine(text, SHA)).toBe(
      `Base: ${SHA}\n\n# plan\n\n\n\`\`\`\nBase: 1111111\n\`\`\`\n`,
    );
  });

  it('[PTS-07] a plan with a script needs a proof, a plan of documents and data needs none (valid)', () => {
    expect(needsProof(planOf(['docs/a.md', 'nx.json']))).toBe(false);
    expect(needsProof(planOf(['packages/a/test/a.spec.ts']))).toBe(true);
    expect(needsProof('# plan\n')).toBe(true);
  });

  it('[PTS-08] only a body with no file block is a conclusion (invalid)', () => {
    expect(isNotNeeded('# request\n\n## Conclusion: not needed\n')).toBe(true);
    expect(isNotNeeded(planOf(['docs/a.md'], '\nNot needed today.\n'))).toBe(false);
    expect(isNotNeeded('# plan\n')).toBe(false);
  });
});
