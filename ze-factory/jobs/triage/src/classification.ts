import { isRecord } from '@better-effect/kernel/guards';
import type { BoardIssue, JSONValue } from '@better-effect/zf-model';
import { classifyFrom, scopesOf, workLabelProblems } from '@better-effect/zf-process-rules';
import type { LabelDefinition } from '@better-effect/zf-process-rules';

type Catalog = readonly LabelDefinition[];
const TITLE = Object.freeze(/^([a-z-]+)(?:\(([a-z-]+)\))?!?:\s/u);
const FINDING = Object.freeze(/^Finding: #[1-9]\d*\/F[1-9]\d*\s*$/mu);

export function optionProblems(value: JSONValue): readonly string[] {
  if (!isRecord(value)) return ['value'];
  return Object.keys(value).filter(
    (key) => key !== 'classifyFrom' || classifyFrom(value) === undefined,
  );
}

function writable(catalog: Catalog, name: string): boolean {
  return catalog.some((row) => row.name === name && row.setBy.includes('triage'));
}

function scopesIn(
  catalog: Catalog,
  header: string,
  scope: string | undefined,
): readonly string[] | undefined {
  const rows = [...header.matchAll(/^Files: (.+)$/gmu)];
  if (rows.length === 0) return scope === undefined ? [] : [`scope:${scope}`];
  if (rows.length > 1) return undefined;
  const files = (rows[0]?.[1] ?? '').split(', ').map((path) => path.replace(/^`([^`]+)`$/u, '$1'));
  if (files.some((path) => !/^[\w@./-]+$/u.test(path) || scopesOf(catalog, [path]).length === 0))
    return undefined;
  return scopesOf(catalog, files);
}

function priorityOf(header: string, labels: readonly string[]): string {
  if (
    !FINDING.test(header) ||
    labels.includes('type:fix') ||
    labels.includes('from:person') ||
    labels.includes('from:audit')
  )
    return 'priority:P2';
  return 'priority:P3';
}

function proposedLabels(catalog: Catalog, issue: BoardIssue): readonly string[] | undefined {
  const title = TITLE.exec(issue.title);
  const labels = new Set(issue.labels);
  const header = metadataOf(issue.body);
  if (title?.[1] !== undefined && !issue.labels.some((name) => name.startsWith('type:')))
    labels.add(`type:${title[1]}`);
  const fallback = issue.labels.some((name) => name.startsWith('scope:')) ? undefined : title?.[2];
  const scopes = scopesIn(catalog, header, fallback);
  if (scopes === undefined) return undefined;
  for (const scope of scopes) labels.add(scope);
  if (!issue.labels.some((name) => name.startsWith('priority:')))
    labels.add(priorityOf(header, [...labels]));
  return [...labels];
}

function metadataOf(body: string): string {
  return /^(?:(?:Origin|Finding|Files): [^\n]*(?:\n|$))*/u.exec(body)?.[0] ?? '';
}

export function additionsOf(catalog: Catalog, issue: BoardIssue): readonly string[] | undefined {
  const labels = proposedLabels(catalog, issue);
  if (labels === undefined) return undefined;
  if (workLabelProblems(catalog, labels).length !== 0) return undefined;
  const additions = labels.filter((name) => !issue.labels.includes(name));
  return additions.every((name) => writable(catalog, name)) ? additions : undefined;
}
