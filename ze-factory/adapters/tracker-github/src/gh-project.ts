import { isArray, isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';

export type Project = (body: string) => string | undefined;

const PATH: Readonly<RegExp> = Object.freeze(/^(?:\.[A-Za-z_]+)+$/u);
const ROWS: Readonly<RegExp> = Object.freeze(/^(\.[A-Za-z_]+)?(?:\.\[\]|\[\])$/u);
export const BLOCKER_ROWS = '.[] | {number, state, closedAt: .closed_at, labels: [.labels[].name]}';
export const DEPENDENCY_ROWS = '.[] | {number, state, labels: [.labels[].name]}';

export const COMMENT_ROW = '{id, url: .html_url}';

export const EVENT_ROWS = '.[] | {id, event, number: .issue.number}';

function lineOf(value: unknown): string {
  if (value === null || value === undefined) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function linesOf(values: readonly unknown[]): string {
  return values.map((value) => `${lineOf(value)}\n`).join('');
}

function parsedOf(body: string): { readonly value: unknown } | undefined {
  const parsed = parseJson(body);
  return parsed.kind === 'ok' ? { value: parsed.value } : undefined;
}

function stepInto(value: unknown, key: string): { readonly value: unknown } | undefined {
  if (value === null || value === undefined) return { value: undefined };
  return isRecord(value) ? { value: value[key] } : undefined;
}

function walked(value: unknown, path: string): { readonly value: unknown } | undefined {
  let at: { readonly value: unknown } | undefined = { value };
  for (const key of path.split('.').slice(1)) {
    if (at === undefined) return undefined;
    at = stepInto(at.value, key);
  }
  return at;
}

function pathProject(path: string): Project {
  return (body) => {
    const parsed = parsedOf(body);
    const found = parsed === undefined ? undefined : walked(parsed.value, path);
    return found === undefined ? undefined : linesOf([found.value]);
  };
}

function rowsProject(path: string): Project {
  return (body) => {
    const parsed = parsedOf(body);
    const found = parsed === undefined ? undefined : walked(parsed.value, path);
    return isArray(found?.value) ? linesOf(found.value) : undefined;
  };
}

function eventRow(row: unknown): Readonly<Record<string, unknown>> | undefined {
  if (!isRecord(row)) return undefined;
  const issue = isRecord(row['issue']) ? row['issue'] : {};
  return { event: row['event'], id: row['id'], number: issue['number'] ?? null };
}

function commentRow(body: string): string | undefined {
  const row = parsedOf(body)?.value;
  return isRecord(row) ? linesOf([{ id: row['id'], url: row['html_url'] }]) : undefined;
}

function dependencyRow(row: unknown): Readonly<Record<string, unknown>> | undefined {
  if (!isRecord(row) || !isArray(row['labels'])) return undefined;
  const labels = row['labels'].map((label) => (isRecord(label) ? label['name'] : undefined));
  if (labels.includes(undefined)) return undefined;
  return { labels, number: row['number'], state: row['state'] };
}

function blockerRow(row: unknown): Readonly<Record<string, unknown>> | undefined {
  const fields = dependencyRow(row);
  if (!fields || !isRecord(row)) return undefined;
  return { ...fields, closedAt: row['closed_at'] ?? null };
}

function shapedRows(
  shape: (row: unknown) => Readonly<Record<string, unknown>> | undefined,
): Project {
  return (body) => {
    const parsed = parsedOf(body);
    if (!isArray(parsed?.value)) return undefined;
    const rows = parsed.value.map(shape);
    return rows.includes(undefined) ? undefined : linesOf(rows);
  };
}

const SHAPED: ReadonlyMap<string, Project> = new Map([
  [COMMENT_ROW, commentRow],
  [BLOCKER_ROWS, shapedRows(blockerRow)],
  [DEPENDENCY_ROWS, shapedRows(dependencyRow)],
  [EVENT_ROWS, shapedRows(eventRow)],
]);

export function projectOf(filter: string | undefined): Project | undefined {
  if (filter === undefined) return (body) => body;
  const shaped = SHAPED.get(filter);
  if (shaped !== undefined) return shaped;
  if (PATH.test(filter)) return pathProject(filter);
  const rows = ROWS.exec(filter);
  return rows === null ? undefined : rowsProject(rows[1] ?? '');
}
