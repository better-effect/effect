import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { unreachable } from '@better-effect/core';
import { isRecordOrArray as isRecord } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import { root } from './support/migration-guide.ts';

const BARREL_PAGES: readonly string[] = [
  'docs/migration/exports/opentelemetry/index.md',
  'docs/migration/exports/effect/observability/index.md',
];
const MODULE_PAGES: readonly string[] = ['NodeSdk', 'WebSdk'];
const ROW_NAME = /^\| <a id="([^"]+)"><\/a>/;
const CELL_BREAK = /(?<!\\)\|/;
const USE_INSTEAD_FROM_END = -5;
const BECOMES = /^\*\*What the module becomes\.\*\* (.+)$/m;

function pageText(page: string): string {
  return readFileSync(path.join(root, page), 'utf8');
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
  return [name, text?.trim().replaceAll('\\|', '|') ?? ''];
}

function guideReplacements(): ReadonlyMap<string, string> {
  return new Map([...BARREL_PAGES.flatMap(barrelRows), ...MODULE_PAGES.map(moduleRow)]);
}

async function loadTable(): Promise<ReadonlyMap<unknown, unknown>> {
  const loaded: unknown = await import(
    pathToFileURL(path.join(root, 'packages/lint/src/rules/migrate-imports/telemetry.ts')).href
  );
  const table: unknown = isRecord(loaded) ? loaded['TELEMETRY_REPLACEMENTS'] : undefined;
  if (!(table instanceof Map)) return unreachable('TELEMETRY_REPLACEMENTS is not a Map');
  return table;
}

describe('[MGT] telemetry replacements and the export guide', () => {
  it('[MGT-01] each replacement equals the text of the export guide', async () => {
    const table = await loadTable();
    const guide = guideReplacements();
    expect([...table].map(([name, text]) => [String(name), text])).toStrictEqual(
      [...table.keys()].map((name) => [String(name), guide.get(String(name))]),
    );
  });

  it('[MGT-02] each telemetry row of the export guide has a replacement', async () => {
    const table = await loadTable();
    const names = [...guideReplacements().keys()];
    expect(names.length).toBeGreaterThan(MODULE_PAGES.length);
    expect(names.filter((name) => !table.has(name))).toStrictEqual([]);
  });
});
