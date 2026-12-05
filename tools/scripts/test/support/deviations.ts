import path from 'node:path';
import type { DeviationsReader } from '../../deviations-audit.ts';

export interface RowCells {
  readonly kind?: string;
  readonly reason?: string;
  readonly enforcedBy?: string;
  readonly betterEffect?: string;
  readonly migration?: string;
  readonly padded?: boolean;
}

export const REPO_ROOT: string = path.resolve(import.meta.dirname, '../../../..');
export const DIRECTORY = 'docs/architecture/arc42';
export const FILE = `${DIRECTORY}/effect-deviations.md`;
export const PART2_FILE = `${DIRECTORY}/effect-deviations-part2.md`;
export const PART3_FILE = `${DIRECTORY}/effect-deviations-part3.md`;
export const OTHER_FILE = `${DIRECTORY}/G6.md`;
export const PART1_HEADER =
  '| ID | Effect default | better-effect | Kind | Reason | Enforced by | Migration |';
export const PART2_HEADER =
  '| DV | Effect | better-effect | Kind | Why | Enforced by | Migration |';
export const DELIMITER = '|---|---|---|---|---|---|---|';

export function deviationRow(id: string, cells: RowCells = {}): string {
  const values = [
    id,
    'Their default',
    cells.betterEffect ?? 'Our default',
    cells.kind ?? 'behaviour',
    cells.reason ?? 'QG-02 easier to debug',
    cells.enforcedBy ?? 'Test QS-06',
    cells.migration ?? 'Nothing to do',
  ];
  const space = cells.padded === true ? '  ' : ' ';
  return `|${values.map((value) => `${space}${value}${space}`).join('|')}|`;
}

export function table(header: string, rows: readonly string[]): string {
  return [header, DELIMITER, ...rows].join('\n');
}

export function memoryReader(files: Readonly<Record<string, string>>): DeviationsReader {
  return {
    listFiles: (directory) =>
      Object.keys(files)
        .filter((file) => path.posix.dirname(file) === directory)
        .map((file) => path.posix.basename(file)),
    readFile: (file) => files[file] ?? '',
    exists: (file) => Object.hasOwn(files, file),
  };
}
