import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { TELEMETRY_REPLACEMENTS } from '../../../../lint/src/rules/migrate-imports/telemetry.ts';
import { REPOSITORY_ROOT } from '../../src/index.ts';

const BARREL_PAGES: readonly string[] = [
  'docs/migration/exports/opentelemetry/index.md',
  'docs/migration/exports/effect/observability/index.md',
];
const MODULE_PAGES: readonly string[] = ['NodeSdk', 'WebSdk'];
const ROW_NAME = /^\| <a id="([^"]+)"><\/a>/;
const CELL_BREAK = /(?<!\\)\|/;
const USE_INSTEAD_FROM_END = -5;
const BECOMES = /^\*\*What the module becomes\.\*\* (.+)$/m;
const GUIDE_LABELS = /^standard → | \(C\d+\)$/g;

function pageText(page: string): string {
  return readFileSync(path.join(REPOSITORY_ROOT, page), 'utf8');
}

function barrelRows(page: string): [string, string][] {
  return pageText(page)
    .split('\n')
    .flatMap((line): [string, string][] => {
      const name = ROW_NAME.exec(line)?.[1];
      const cell = line.split(CELL_BREAK).at(USE_INSTEAD_FROM_END);
      if (name === undefined || cell === undefined) return [];
      return [[name, cell.trim().replaceAll('\\|', '|')]];
    });
}

function moduleRow(name: string): [string, string] {
  const text = BECOMES.exec(pageText(`docs/migration/exports/opentelemetry/${name}.md`))?.[1];
  return [name, text?.trim().replaceAll('\\|', '|').replaceAll(GUIDE_LABELS, '') ?? ''];
}

function guideReplacements(): ReadonlyMap<string, string> {
  return new Map([...BARREL_PAGES.flatMap(barrelRows), ...MODULE_PAGES.map(moduleRow)]);
}

describe('[MGT] telemetry replacements and the export guide', () => {
  it('[MGT-01] each replacement equals the text of the export guide', () => {
    const guide = guideReplacements();
    expect([...TELEMETRY_REPLACEMENTS]).toStrictEqual(
      [...TELEMETRY_REPLACEMENTS.keys()].map((name) => [name, guide.get(name)]),
    );
  });

  it('[MGT-02] each telemetry row of the export guide has a replacement', () => {
    const names = [...guideReplacements().keys()];
    expect(names.length).toBeGreaterThan(MODULE_PAGES.length);
    expect(names.filter((name) => !TELEMETRY_REPLACEMENTS.has(name))).toStrictEqual([]);
  });
});
