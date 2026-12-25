export const GAP = '  ';

export function tableOf(
  header: readonly string[],
  rows: readonly (readonly string[])[],
): readonly string[] {
  const widths = header.map((name, column) =>
    Math.max(name.length, ...rows.map((row) => (row[column] ?? '').length)),
  );
  const line = (cells: readonly string[]): string =>
    cells
      .map((cell, column) =>
        column === 0 ? cell.padEnd(widths[column] ?? 0) : cell.padStart(widths[column] ?? 0),
      )
      .join(GAP)
      .trimEnd();
  return [line(header), ...rows.map((row) => line(row))];
}

export function minutesText(value: number): string {
  return value.toFixed(1);
}

export function secondsText(value: number): string {
  return value.toFixed(1);
}

export function tokensText(value: number): string {
  return String(Math.round(value));
}
