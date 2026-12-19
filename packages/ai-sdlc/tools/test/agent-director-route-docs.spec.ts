import { describe, expect, it } from '@rstest/core';
import { docLinesOf, routeDocProblems } from '../agent-director/src/route-docs.ts';
import { targetOf } from '../agent-director/src/route-lines.ts';
import type { RouteLine } from '../agent-director/src/route-lines.ts';

const TEXT = [
  '# Route',
  '<switch>',
  '',
  '- When the issue waits: go back to your task.',
  '- When the issue is in plan: read `ai-sdlc/routes/in-plan.md`.',
  '- When the plan is approved: complete the label transition with `ai-sdlc/responsibilities/a.md`.',
  '- When a thing holds (`ai-sdlc/common-knowledge/x.md`): read `ai-sdlc/responsibilities/b.md`, then see `ai-sdlc/y.md`.',
  '',
  '</switch>',
].join('\n');

const line = (condition: string, target: string): RouteLine => ({
  file: 'by-state',
  condition,
  handling: 'mechanical',
  target,
});

const INVENTORY: readonly RouteLine[] = [
  line('When the issue waits', ''),
  line('When the issue is in plan', 'routes/in-plan.md'),
  line('When the plan is approved', 'responsibilities/a.md'),
  line('When a thing holds (ai-sdlc/common-knowledge/x.md)', 'responsibilities/b.md'),
];

function problems(text: string, lines = INVENTORY, partial = false): readonly string[] {
  return routeDocProblems({ file: 'by-state', text, folder: 'ai-sdlc', lines, partial });
}

describe('route-docs: unit tests generated from this BDD description: Given the text of a route file and the inventory of its lines, When the lines of the text are compared with the inventory, Then each switch line gives its condition and the file it reads, a line with no file reads nothing, and a missing, new, renamed or retargeted line is named', () => {
  it('[ADRD-01] each switch line gives its condition and the first file after the condition that it reads or completes with, with the folder cut off', () => {
    expect(docLinesOf(TEXT, 'ai-sdlc')).toStrictEqual([
      { condition: 'When the issue waits', target: '' },
      { condition: 'When the issue is in plan', target: 'routes/in-plan.md' },
      { condition: 'When the plan is approved', target: 'responsibilities/a.md' },
      {
        condition: 'When a thing holds (ai-sdlc/common-knowledge/x.md)',
        target: 'responsibilities/b.md',
      },
    ]);
  });

  it('[ADRD-02] a file that matches its inventory has no problem', () => {
    expect(problems(TEXT)).toStrictEqual([]);
  });

  it('[ADRD-03] a line that the inventory lacks, a line that the file lacks, a renamed condition and a retargeted line are each named', () => {
    expect(problems(TEXT, INVENTORY.slice(0, 3))).toStrictEqual([
      'by-state: the inventory has no line for When a thing holds (ai-sdlc/common-knowledge/x.md) -> responsibilities/b.md',
    ]);
    expect(
      problems(TEXT.replace('- When the plan is approved', '- When the plan is not')),
    ).toStrictEqual([
      'by-state: line 3 is "When the plan is not", the inventory has "When the plan is approved"',
    ]);
    expect(problems(TEXT.replace('routes/in-plan.md', 'routes/in-red.md'))).toStrictEqual([
      'by-state: "When the issue is in plan" reads routes/in-red.md, the inventory has routes/in-plan.md',
    ]);
    expect(
      problems(
        TEXT.split('\n')
          .filter((entry) => !entry.includes('waits'))
          .join('\n'),
      ),
    ).toStrictEqual([
      'by-state: line 1 is "When the issue is in plan", the inventory has "When the issue waits"',
      'by-state: line 2 is "When the plan is approved", the inventory has "When the issue is in plan"',
      'by-state: line 3 is "When a thing holds (ai-sdlc/common-knowledge/x.md)", the inventory has "When the plan is approved"',
      'by-state: the inventory line "When a thing holds (ai-sdlc/common-knowledge/x.md)" is not in the file',
    ]);
  });

  it('[ADRD-04] a partial inventory accepts more lines in the file, and still names a changed line', () => {
    expect(problems(TEXT, INVENTORY.slice(0, 2), true)).toStrictEqual([]);
    expect(problems(TEXT, [line('When the issue waits', 'x.md')], true)).toStrictEqual([
      'by-state: "When the issue waits" reads nothing, the inventory has x.md',
    ]);
  });

  it('[ADRD-05] a text with no switch block has no line, and a file outside the folder keeps its path', () => {
    expect(docLinesOf('no switch here', 'ai-sdlc')).toStrictEqual([]);
    expect(targetOf('- When a: read `other/z.md`.', 'ai-sdlc')).toBe('other/z.md');
    expect(targetOf('- When a: go back.', 'ai-sdlc')).toBe('');
  });
});
