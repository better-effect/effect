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

function declaredOrigin(body: string): string | undefined {
  const rows = [...body.matchAll(/^Origin: ([a-z-]+)\s*$/gmu)];
  if (rows.length !== 1) return undefined;
  return rows[0]?.[1];
}

function writable(catalog: Catalog, name: string): boolean {
  return catalog.some((row) => row.name === name && row.setBy.includes('triage'));
}

function scopesIn(catalog: Catalog, body: string, scope: string | undefined): readonly string[] {
  const files = [...body.matchAll(/`([\w@.-]+(?:\/[\w@.-]+)*)`/gu)].flatMap(([, path]) =>
    path !== undefined && (path.includes('/') || catalog.some((row) => row.paths.includes(path)))
      ? [path]
      : [],
  );
  const paths = scopesOf(catalog, files);
  if (paths.length > 0) return paths;
  return scope === undefined ? [] : [`scope:${scope}`];
}

function priorityOf(issue: BoardIssue, labels: readonly string[]): string {
  if (!FINDING.test(issue.body) || labels.includes('type:fix')) return 'priority:P2';
  return 'priority:P3';
}

export function additionsOf(catalog: Catalog, issue: BoardIssue): readonly string[] | undefined {
  const title = TITLE.exec(issue.title);
  const labels = new Set(issue.labels);
  const add = (axis: string, value: string | undefined) => {
    if (value !== undefined && !issue.labels.some((name) => name.startsWith(axis)))
      labels.add(`${axis}${value}`);
  };
  add('from:', declaredOrigin(issue.body));
  add('type:', title?.[1]);
  const fallback = issue.labels.some((name) => name.startsWith('scope:')) ? undefined : title?.[2];
  for (const scope of scopesIn(catalog, issue.body, fallback)) labels.add(scope);
  if (!issue.labels.some((name) => name.startsWith('priority:')))
    labels.add(priorityOf(issue, [...labels]));
  if (workLabelProblems(catalog, [...labels]).length !== 0) return undefined;
  const additions = [...labels].filter((name) => !issue.labels.includes(name));
  return additions.every((name) => writable(catalog, name)) ? additions : undefined;
}
