import { describe, expect, it } from '@rstest/core';
import { labelCatalog, labelDrift, scopesOf, workLabelProblems } from '../src/label-catalog.ts';

import { readFileSync } from 'node:fs';
import path from 'node:path';
const LABEL_CATALOG = labelCatalog(
  readFileSync(
    path.join(import.meta.dirname, '../../../../ai-sdlc/repository/config/labels.md'),
    'utf8',
  ),
);
describe('repository label catalog', () => {
  it('specifies the owner and GitHub description once for every label', () => {
    expect(LABEL_CATALOG).toHaveLength(95);
    expect(new Set(LABEL_CATALOG.map((row) => row.name)).size).toBe(LABEL_CATALOG.length);
    for (const row of LABEL_CATALOG) {
      expect(row.description.length).toBeGreaterThan(0);
      expect(row.description.length).toBeLessThanOrEqual(100);
      expect(row.setBy.length).toBeGreaterThan(0);
      expect(row.color).toMatch(/^[a-f0-9]{6}$/u);
    }
    expect(labelDrift(LABEL_CATALOG, LABEL_CATALOG)).toEqual([]);
  });
  it('reports the offending unknown label without scheduling a deletion', () => {
    const extra = { name: 'type:other', description: 'unknown', color: 'cccccc' };
    expect(labelDrift(LABEL_CATALOG, [...LABEL_CATALOG, extra])).toEqual([
      { kind: 'unknown', name: extra.name },
    ]);
    expect(workLabelProblems(LABEL_CATALOG, ['type:other'])).toContain('unknown type:other');
  });
  it('updates case differences in place and retains the actual target name', () => {
    const live = LABEL_CATALOG.map((row) =>
      row.name === 'priority:P3' ? { ...row, name: 'priority:p3' } : row,
    );
    expect(labelDrift(LABEL_CATALOG, live)).toEqual([
      {
        kind: 'update',
        previous: 'priority:p3',
        label: LABEL_CATALOG.find((row) => row.name === 'priority:P3'),
      },
    ]);
  });
  it('maps folder boundaries, supports multiple scopes and checks the planned files', () => {
    const files = [
      'packages/core/src/index.ts',
      'packages/tools/a.ts',
      'AGENTS.md',
      'docs/site/a',
      'ze-factory/apps/x',
      'packages/core/test/a',
    ];
    expect(scopesOf(LABEL_CATALOG, files)).toEqual([
      'scope:core',
      'scope:checks',
      'scope:process',
      'scope:site',
      'scope:factory',
    ]);
    expect(scopesOf(LABEL_CATALOG, ['packages/corex/foo', 'README.md', '.github/a'])).toEqual([
      'scope:root',
    ]);
    const labels = ['type:fix', 'from:person', 'priority:P2', ...scopesOf(LABEL_CATALOG, files)];
    expect(workLabelProblems(LABEL_CATALOG, labels, files)).toEqual([]);
    expect(workLabelProblems(LABEL_CATALOG, [...labels, 'from:red'])).toContain('multiple from');
    expect(workLabelProblems(LABEL_CATALOG, labels, ['packages/wire/a'])).toContain(
      'missing scope:wire',
    );
  });
});
