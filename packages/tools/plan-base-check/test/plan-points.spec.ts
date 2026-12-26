import { describe, expect, it } from '@rstest/core';
import { parsePlan } from '@better-effect/tools-plan-readers';
import { issueOf, lockedPackages, pointLines, redFilesOf } from '../src/index.ts';
import type { PointFacts } from '../src/index.ts';

const FACTS: PointFacts = {
  generated: new Set(),
  issue: 7,
  allowed: [],
  locked: new Set(),
  ownPackages: new Set(),
};
const SECTIONS = '## Readers\n- **Hostile input:** none\n- Unconverted files: none\n';

function points(text: string, facts: Partial<PointFacts> = {}): readonly string[] {
  return pointLines(text, parsePlan(text, new Set()), { ...FACTS, ...facts });
}

function redBlock(file: string): string {
  return `### ${file}\n- **Who:** RED\n`;
}

describe('points of a plan that the runner refuses later: unit tests generated from this BDD description: Given the text of a plan and the facts of main, When its points are made, Then a RED file outside the RED scope is a point unless the red-files block names it or a tool makes it (PLPT-01, PLPT-02), a file under .github with no commitAllow entry is a point when the issue and the list are known (PLPT-03), a package that the lockfile lacks is a point and a runtime, an own package and a locked one are none (PLPT-04), a missing line for Readers, Hostile input or Unconverted files is a point of a plan with files only (PLPT-05), and an empty text, a text with no issue line and a lockfile of another form give nothing (PLPT-06)', () => {
  it('[PLPT-01] a RED file outside the RED scope is a point, and a file of the scope or of GREEN is none (valid, invalid)', () => {
    const text = [
      '## How',
      redBlock('docs/guide.md'),
      redBlock('packages/a/test/x.spec.ts'),
      redBlock('packages/tools/b/src/stub.ts'),
      redBlock('ze-factory/domain/c/src/stub.ts'),
      redBlock('.changeset/new.md'),
      '### docs/green.md',
      '- Who: GREEN, after RED',
      SECTIONS,
    ].join('\n');
    expect(redFilesOf(text, parsePlan(text, new Set()))).not.toContain('docs/green.md');
    expect(points(text)).toStrictEqual([
      'docs/guide.md is a RED file outside the RED scope: the red-files block must name it',
    ]);
  });

  it('[PLPT-02] a RED file that the red-files block names or that a tool makes is no point (valid)', () => {
    const text = `## How\n${redBlock('docs/guide.md')}${redBlock('docs/made.json')}${SECTIONS}`;
    const named = `${text}\n<!-- red-files\n- docs/guide.md\n-->\n`;
    expect(points(named, { generated: new Set(['docs/made.json']) })).toStrictEqual([]);
    expect(points(named)).toHaveLength(1);
  });

  it('[PLPT-03] a file under .github needs an entry for the issue, and an unknown issue or list gives no point (valid, invalid)', () => {
    const text = `## How\n### .github/workflows/ci.yml\n${SECTIONS}`;
    expect(points(text)).toStrictEqual([
      'the runner commits no change of .github/workflows/ci.yml for #7: commitAllow has no entry, and only the owner adds one',
    ]);
    expect(points(text, { allowed: ['.github/workflows/ci.yml'] })).toStrictEqual([]);
    expect(points(text, { allowed: undefined })).toStrictEqual([]);
    expect(points(text, { issue: undefined })).toStrictEqual([]);
  });

  it('[PLPT-04] a package that the lockfile lacks is a point; a range needs only the name (valid, invalid)', () => {
    const locked = lockedPackages("  '@a/b@1.2.3':\n  plain@2.0.0(peer@1.0.0):\n");
    const facts = { locked, ownPackages: new Set(['@own/a']) };
    const text =
      'Add `@a/b@1.2.3`, `plain@^2.1.0`, `@a/b@1.3.0`, `lost@^1.0.0`, `@own/a@1.0.0`, `node@24` and `pnpm add left`.';
    expect(points(text, facts)).toStrictEqual([
      'pnpm-lock.yaml on main has no @a/b@1.3.0: the runner refuses a new external dependency',
      'pnpm-lock.yaml on main has no lost: the runner refuses a new external dependency',
    ]);
    expect(points(text)).toStrictEqual([]);
  });

  it('[PLPT-05] a plan with files names each section that has no line, and a request with no file block names none (valid, invalid)', () => {
    expect(points('## How\n### a/b.ts\n## Readers\n')).toStrictEqual([
      'no line for Hostile input, Unconverted files: write the section, or its name and `none` with the reason',
    ]);
    expect(points(`## How\n### a/b.ts\n${SECTIONS}`)).toStrictEqual([]);
    expect(points('Please change `a/b.ts`.')).toStrictEqual([]);
  });

  it('[PLPT-06] an empty text, a text with no issue line and a lockfile of another form give nothing (exceptional)', () => {
    expect(points('')).toStrictEqual([]);
    expect(issueOf('# #12 a title\n')).toBe(12);
    expect(issueOf('see #12')).toBeUndefined();
    expect(lockedPackages('not: a lockfile\n')).toStrictEqual(new Set());
  });
});
