import { isRecord } from '@better-effect/kernel/guards';

export type Row = Readonly<Record<string, unknown>>;

export function textField(row: Row, key: string): string | undefined {
  const value = row[key];
  return typeof value === 'string' ? value : undefined;
}

export function numberField(row: Row, key: string): number | undefined {
  const value = row[key];
  return typeof value === 'number' ? value : undefined;
}

export function recordField(row: Row, key: string): Row | undefined {
  const value = row[key];
  return isRecord(value) ? value : undefined;
}

export function textOrEmpty(row: Row, key: string): string {
  return textField(row, key) ?? '';
}
