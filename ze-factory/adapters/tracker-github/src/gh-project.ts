import { isArray, isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';

export type Project = (body: string) => string | undefined;

const PATH: Readonly<RegExp> = Object.freeze(/^(?:\.[A-Za-z_]+)+$/u);
const ROWS: Readonly<RegExp> = Object.freeze(/^(\.[A-Za-z_]+)?(?:\.\[\]|\[\])$/u);
export const DEPENDENCY_ROWS = '.[] | {number, state, labels: [.labels[].name]}';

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

function dependencyRow(row: unknown): Readonly<Record<string, unknown>> | undefined {
  if (!isRecord(row) || !isArray(row['labels'])) return undefined;
  const labels = row['labels'].map((label) => (isRecord(label) ? label['name'] : undefined));
  if (labels.includes(undefined)) return undefined;
  return { labels, number: row['number'], state: row['state'] };
}

const dependencyProject: Project = Object.freeze((body: string) => {
  const parsed = parsedOf(body);
  if (!isArray(parsed?.value)) return undefined;
  const rows = parsed.value.map(dependencyRow);
  return rows.includes(undefined) ? undefined : linesOf(rows);
});

export function projectOf(filter: string | undefined): Project | undefined {
  if (filter === undefined) return (body) => body;
  if (filter === DEPENDENCY_ROWS) return dependencyProject;
  if (PATH.test(filter)) return pathProject(filter);
  const rows = ROWS.exec(filter);
  return rows === null ? undefined : rowsProject(rows[1] ?? '');
}
