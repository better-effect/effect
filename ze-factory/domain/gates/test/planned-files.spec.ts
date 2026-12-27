import { describe, expect, it } from '@rstest/core';
import { isPlanned, plannedFilesOf, redFilesOf } from '../src/planned-files.ts';
import { globMatcherOf } from '../src/path-patterns.ts';
import { generatedMatcher } from '../src/generated-files.ts';

const PLAN = [
  '# The plan',
  'Base: 7566a135',
  '## Why',
  '### src/not-listed.ts',
  '## 🔧 How',
  '### 1. `src/a.ts:12-20` (edit)',
  'What: an edit.',
  '```md',
  '### src/in-a-fence.ts',
  '```',
  '### test/a.spec.ts, b.spec.ts (new)',
  '- [ ] change `src/c.ts:3` and `word`',
  '### packages/{x,y}/index.ts',
  '### Readers of the change',
  '### What stays',
  '## Tests',
  '### src/after.ts',
  '<!-- red-files',
  'tools/project.json',
  '',
  'pnpm-lock.yaml',
  '-->',
].join('\n');

describe('the files that a plan lists: unit tests generated from this BDD description: Given the text of a plan, When its files are read, Then each file heading of the How section gives its paths with their notes, and a heading in a fence, of another section or of the readers gives none (PLF-01, PLF-02), the red-files block gives its lines (PLF-03), a file is planned by its path, by a pattern or by the block (PLF-04), and the generated files are those that the attributes mark (PLF-05, PLF-06), and a pattern of a path is read with its usual signs (PLF-07)', () => {
  it('[PLF-01] headings and task lines of the How section give the paths, a short name takes the folder of its neighbour (valid)', () => {
    const { files } = plannedFilesOf(PLAN);
    expect(files.map((file) => file.path)).toStrictEqual([
      'src/a.ts',
      'test/a.spec.ts',
      'test/b.spec.ts',
      'src/c.ts',
      'packages/{x,y}/index.ts',
    ]);
    expect(files[1]?.note).toBe('(new)');
    expect(files[0]?.text).toContain('What: an edit.');
  });

  it('[PLF-02] a text with no How section and an empty text list no file (invalid, exceptional)', () => {
    expect(plannedFilesOf('### src/a.ts').files).toStrictEqual([]);
    expect(plannedFilesOf('')).toStrictEqual({ files: [], redFiles: [] });
  });

  it('[PLF-03] the red-files block gives each line that is not empty, and no block gives none (valid, invalid)', () => {
    expect(redFilesOf(PLAN)).toStrictEqual(['tools/project.json', 'pnpm-lock.yaml']);
    expect(redFilesOf('red-files\na.ts')).toStrictEqual([]);
  });

  it('[PLF-04] a file is planned by its path, by a pattern and by the red-files block, and another file is not (valid, invalid)', () => {
    const plan = plannedFilesOf(PLAN);
    for (const file of ['src/a.ts', 'packages/y/index.ts', 'pnpm-lock.yaml']) {
      expect(isPlanned(plan, file)).toBe(true);
    }
    expect(isPlanned(plan, 'src/b.ts')).toBe(false);
  });

  it('[PLF-05] a generated pattern matches at the root, in a folder and by its name alone (valid)', () => {
    const generated = generatedMatcher(
      [
        '/pnpm-lock.yaml linguist-generated=true generator=tool:pnpm',
        'docs/exports/** linguist-generated',
        '.lintrc.json linguist-generated=true',
      ].join('\n'),
    );
    expect(generated('pnpm-lock.yaml')).toBe(true);
    expect(generated('docs/exports/a/b.md')).toBe(true);
    expect(generated('packages/a/.lintrc.json')).toBe(true);
    expect(generated('packages/a/pnpm-lock.yaml')).toBe(false);
  });

  it('[PLF-06] a comment, another attribute, a false value and an empty file mark nothing (invalid, exceptional)', () => {
    const lines = '# a.ts linguist-generated=true\na.ts text\na.ts linguist-generated=false';
    expect(generatedMatcher(lines)('a.ts')).toBe(false);
    expect(generatedMatcher('')('a.ts')).toBe(false);
  });

  it('[PLF-07] a pattern takes any depth, one name, one sign or one of a list, and a sign of a regular expression stands for itself (valid, invalid, exceptional)', () => {
    expect(globMatcherOf(['a/**'])('a/b/c.ts')).toBe(true);
    expect(globMatcherOf(['**/x.ts'])('x.ts')).toBe(true);
    expect(globMatcherOf(['a/*.ts'])('a/b/c.ts')).toBe(false);
    expect(globMatcherOf(['a/{b,c}?.ts'])('a/c1.ts')).toBe(true);
    expect(globMatcherOf(['a/[id]+(x).ts'])('a/[id]+(x).ts')).toBe(true);
    expect(globMatcherOf(['a.ts'])('abts')).toBe(false);
    expect(globMatcherOf(['a-b/**'])('a-b/c-d.ts')).toBe(true);
    expect(globMatcherOf(['a{b,c.ts'])('a{b,c.ts')).toBe(true);
    expect(globMatcherOf([])('a.ts')).toBe(false);
  });
});
