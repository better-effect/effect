import { byName, GUIDE_PATH, RECIPE_DRAFT_PREFIX } from './api-map-model.ts';
import type { SpecEntry, UpgradeRow } from './api-map-model.ts';

export const cell = (text: string): string => text.replaceAll('|', '\\|').replaceAll('\n', ' ');
const tableRow = (cells: readonly string[]): string =>
  `|${cells.map((text) => ` ${cell(text)} |`).join('')}`;
export const link = (text: string, target: string): string => `[${text}](${target})`;

export const noPackage = (entry: SpecEntry): string =>
  entry.key.startsWith(RECIPE_DRAFT_PREFIX)
    ? 'no package yet (recipe draft, DL-05)'
    : 'no package yet';
export const target = (entry: SpecEntry): string =>
  entry.pkg === undefined ? noPackage(entry) : `\`${entry.pkg}\` \`${entry.subpath ?? '.'}\``;

export const outcomeCounts = (rows: readonly UpgradeRow[]): string =>
  ['exact', 'inferred', 'defaulted', 'fallback']
    .map((outcome) => `${outcome} ${String(rows.filter((row) => row.outcome === outcome).length)}`)
    .join(', ');

export function upgradeTable(rows: readonly UpgradeRow[]): string[] {
  return [
    '| Effect API | Becomes | Introduces | Outcome | Confidence | Fix | Group | Guide | Deviations | Decisions |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map((row) =>
      tableRow([
        `\`${row.key}\``,
        row.replacement,
        row.introduces.map((name) => `\`${name}\``).join(', '),
        row.outcome,
        row.confidence,
        row.fix,
        row.group,
        link(row.anchor, `${GUIDE_PATH}#${row.anchor}`),
        row.deviations.join(', '),
        row.decisions.join(', '),
      ]),
    ),
  ];
}

export const byKey = (left: UpgradeRow, right: UpgradeRow): number => byName(left.key, right.key);
