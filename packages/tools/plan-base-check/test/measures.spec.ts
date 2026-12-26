import { describe, expect, it } from '@rstest/core';
import { parsePlan } from '@better-effect/tools-plan-readers';
import {
  criteriaOf,
  measureLines,
  plannedIdsOf,
  READER_LIMIT,
  shortReaders,
} from '../src/index.ts';
import type { MainFacts } from '../src/index.ts';

const facts: MainFacts = {
  tracked: new Set(['packages/a/src/x.ts', 'packages/a/test/x.spec.ts', 'tools/project.json']),
  targets: new Map([['tools', new Set(['doc-pages'])]]),
  sharedTargets: new Set(['lint']),
  scripts: new Set(['tools:script']),
  testIds: new Map([
    ['USED-01', ['packages/a/test/x.spec.ts']],
    ['USED-02', ['packages/a/test/other.spec.ts']],
  ]),
  decisions: [
    '| DL-10 | decided | old row |',
    '| DL-20 | decided (replaces DL-10 and DL-11) | new row |',
    '| DL-30 | decided (extends DL-10) | other row |',
  ].join('\n'),
};

function measured(text: string): readonly string[] {
  return measureLines(text, parsePlan(text, facts.tracked), facts);
}

describe('measures of a plan: unit tests generated from this BDD description: Given the text of a plan and the facts of main, When the plan is measured, Then a criterion with a number, Given, When and Then gives no point and one that lacks a part is named (PBM-01), a note, an old or a moved criterion and a fenced line give none (PBM-02), a path that is not on main is a point unless the plan makes it (PBM-03), a target that its project does not have is a point (PBM-04), a test id that an unlisted spec holds and an open id are points (PBM-05), a replaced decision with no newer id is a point (PBM-06), and a long list of readers is cut with the specs first and the pages last (PBM-07)', () => {
  it('[PBM-01] a criterion that lacks a number, a When or a Then is named (invalid)', () => {
    const good = '1. **Given** a file, **when** it is read, **then** it passes.';
    expect(measured(`## ✅ Acceptance criteria\n\n${good}\n`)).toStrictEqual([]);
    const text = `## Acceptance criteria\n\n${good}\n2. Given a, then b.\n3. Given c,\n   when d.\n4. Given e, then f.\n`;
    expect(measured(text)).toStrictEqual(['criteria 2, 4 have no When', 'criterion 3 has no Then']);
    expect(measured('## Acceptance criteria\n- Given a, when b, then c.\n')).toStrictEqual([
      'criterion "Given a, when b, then c." has no number',
    ]);
  });

  it('[PBM-02] a note, an old or moved criterion, a named bullet and a fenced line give no point (exceptional)', () => {
    const text = [
      '## Acceptance criteria',
      '1. (moved to follow-up A) Given a then b.',
      '2. Old: "Given a, then b".',
      '- a note of the planner, given for the reader',
      '```',
      '3. Given a, then b.',
      '```',
      '## Next',
      '4. Given a, then b.',
    ].join('\n');
    expect(measured(text)).toStrictEqual([]);
    expect(
      criteriaOf('## Acceptance criteria\n- **AC 2.** Given a, when b, then c.'),
    ).toStrictEqual([
      { name: 'AC 2', isNumbered: true, text: '**AC 2.** Given a, when b, then c.' },
    ]);
    expect(criteriaOf('no section')).toStrictEqual([]);
  });

  it('[PBM-03] a path that is not on main is a point, and not when the plan makes it or it is no path of the repository (valid, invalid)', () => {
    const text = [
      '## How',
      '### packages/a/src/made.ts (new)',
      'It reads `packages/a/src/x.ts:3`, `packages/a/src/made.ts` and `packages/a/src/lost.ts`.',
      'A new file is `packages/a/src/later.ts`.',
      'Then `packages/a/src/later.ts` and `elsewhere/b.ts` follow.',
    ].join('\n');
    expect(measured(text)).toStrictEqual(['the path packages/a/src/lost.ts is not on main']);
  });

  it('[PBM-04] a target that its project does not have is a point, and not when the plan changes a project file (invalid)', () => {
    const line =
      'Run `pnpm nx run tools:api-map`, `tools:doc-pages`, `tools:lint`, `tools:script` and `other:run`.';
    expect(measured(line)).toStrictEqual(['the project tools has no target api-map']);
    expect(measured(`## How\n### tools/project.json\n${line}`)).toStrictEqual([]);
  });

  it('[PBM-05] a test id in a spec that the plan does not list and an open id are points (invalid)', () => {
    const text = [
      '## How',
      '### packages/a/test/x.spec.ts',
      "it('[USED-01] kept', async () => {});",
      "it('[USED-02] taken', () => {});",
      "it.each(rows)('[FREE-01] free', () => {});",
      "it('[FREE-nn] open', () => {});",
      "it('[B-12] a row of the ledger', () => {});",
    ].join('\n');
    expect(plannedIdsOf(text)).toStrictEqual(['USED-01', 'USED-02', 'FREE-01']);
    expect(measured(text)).toStrictEqual([
      'the test id [USED-02] is in use in packages/a/test/other.spec.ts',
      'the case title "[FREE-nn] open" has no final test id',
    ]);
  });

  it('[PBM-06] a replaced decision is a point until the plan names the newer one (invalid)', () => {
    expect(measured('As DL-10 says.')).toStrictEqual([
      'DL-10 is replaced by DL-20, which the plan does not name',
    ]);
    expect(measured('As DL-10 says, and DL-20 after it.')).toStrictEqual([]);
  });

  it('[PBM-07] a long list of readers holds the specs first, the pages last and the count of the rest (exceptional)', () => {
    const pages = Array.from({ length: READER_LIMIT }, (_, at) => `  docs/${String(at)}.md (page)`);
    const short = shortReaders([
      'plan-readers: src/a.ts has 63 readers that the plan does not list.',
      'Fix: add a file block.',
      ...pages,
      '  test/scan.spec.ts (holds the folder src/a/b as text)',
      '  src/b.ts (imports ./a.ts)',
      '  test/a.spec.ts (imports ../src/a.ts)',
      'Guide: g',
    ]);
    expect(short.slice(0, 5)).toStrictEqual([
      'plan-readers: src/a.ts has 63 readers that the plan does not list.',
      '  test/a.spec.ts (imports ../src/a.ts)',
      '  src/b.ts (imports ./a.ts)',
      '  test/scan.spec.ts (holds the folder src/a/b as text)',
      '  docs/0.md (page)',
    ]);
    expect(short).toHaveLength(READER_LIMIT + 2);
    expect(short.at(-1)).toBe('  and 3 more');
    expect(shortReaders([])).toStrictEqual([]);
  });
});
