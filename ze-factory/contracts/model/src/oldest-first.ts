interface DatedRow {
  readonly createdAt: string;
  readonly id: number;
}

function timeOf(row: DatedRow): number {
  const time = Date.parse(row.createdAt);
  return Number.isNaN(time) ? 0 : time;
}

export function oldestFirst(a: DatedRow, b: DatedRow): number {
  const gap = timeOf(a) - timeOf(b);
  return gap === 0 ? a.id - b.id : gap;
}
