/** The pieces of Markdown that the package pages and the overview pages share. */
import { byName, GUIDE_PATH } from './api-map-model.ts';
import type { SpecEntry, UpgradeRow } from './api-map-model.ts';

export const cell = (text: string): string => text.replaceAll('|', '\\|').replaceAll('\n', ' ');
export const link = (text: string, target: string): string => `[${text}](${target})`;

export const noPackage = (entry: SpecEntry): string =>
  entry.key.startsWith('adapter-') ? 'no package yet (recipe draft, DL-05)' : 'no package yet';
export const target = (entry: SpecEntry): string =>
  entry.pkg === undefined ? noPackage(entry) : `\`${entry.pkg}\` \`${entry.subpath ?? '.'}\``;

export const outcomeCounts = (rows: readonly UpgradeRow[]): string =>
  ['exact', 'inferred', 'defaulted', 'fallback']
    .map((outcome) => `${outcome} ${String(rows.filter((row) => row.outcome === outcome).length)}`)
    .join(', ');

/** The upgrade table: one row per Effect API, with what it becomes and how sure the rewrite is. */
export function upgradeTable(rows: readonly UpgradeRow[]): string[] {
  return [
    '| Effect API | Becomes | Introduces | Outcome | Confidence | Fix | Group | Guide | Deviations | Decisions |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map((row) =>
      [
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
      ]
        .map(cell)
        .reduce((line, text) => `${line} ${text} |`, '|'),
    ),
  ];
}

export const byKey = (left: UpgradeRow, right: UpgradeRow): number => byName(left.key, right.key);
