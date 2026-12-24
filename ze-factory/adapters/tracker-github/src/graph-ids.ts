import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { recordField } from './row-fields.ts';
import type { Row } from './row-fields.ts';

const DECIMAL: Readonly<RegExp> = Object.freeze(/^[1-9]\d{0,15}$/u);

export function fullIDOf(value: unknown): number | undefined {
  if (typeof value !== 'string' || !DECIMAL.test(value)) return undefined;
  const id = Number(value);
  return Number.isSafeInteger(id) && String(id) === value ? id : undefined;
}

export function graphDataOf(output: string): Row | undefined {
  const parsed = parseJson(output);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  return recordField(parsed.value, 'data');
}

export function errorPathsOf(output: string): readonly (readonly unknown[])[] {
  const parsed = parseJson(output);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return [];
  const errors = parsed.value['errors'];
  if (errors === undefined) return [];
  if (!Array.isArray(errors)) return [[]];
  return errors.map((each: unknown) => {
    const path: unknown = isRecord(each) ? each['path'] : undefined;
    return Array.isArray(path) ? path.map((key: unknown) => key) : [];
  });
}

export function touches(
  paths: readonly (readonly unknown[])[],
  prefix: readonly unknown[],
): boolean {
  return paths.some((each) => prefix.every((key, at) => at >= each.length || each[at] === key));
}

export function repositoryOf(output: string): Row | undefined {
  const data = graphDataOf(output);
  return data === undefined ? undefined : recordField(data, 'repository');
}

export function nodesOf(row: Row | undefined): readonly unknown[] {
  const nodes = row?.['nodes'];
  return Array.isArray(nodes) ? nodes : [];
}

export function wholeNodesOf(connection: Row | undefined): readonly Row[] | undefined {
  if (connection === undefined) return undefined;
  const nodes = nodesOf(connection);
  const records = nodes.filter(isRecord);
  const whole = records.length === nodes.length;
  return whole && connection['totalCount'] === nodes.length ? records : undefined;
}

export function loginOf(author: Row | undefined): string {
  if (author === undefined) return '';
  const login = author['login'];
  const name = typeof login === 'string' ? login : '';
  return author['__typename'] === 'Bot' && name !== '' ? `${name}[bot]` : name;
}
