import { isRecord, isString } from '@better-effect/kernel/guards';
import { isoOf } from '@better-effect/zf-model';
import type { JSONValue } from '@better-effect/zf-model';

export function classifyFrom(value: JSONValue | undefined): number | undefined {
  const start = isRecord(value) ? value['classifyFrom'] : undefined;
  if (!isString(start)) return undefined;
  const time = Date.parse(start);
  if (!Number.isFinite(time)) return undefined;
  const iso = isoOf(time);
  return start === iso || start === iso.replace('.000Z', 'Z') ? time : undefined;
}

export interface RemoteLabel {
  readonly name: string;
  readonly description: string;
  readonly color: string;
}
export interface LabelDefinition extends RemoteLabel {
  readonly paths: readonly string[];
  readonly axis: string;
  readonly setBy: readonly string[];
}
function fieldsOf(line: string) {
  const fields = line
    .split('|')
    .slice(1, -1)
    .map((value) => value.trim());
  if (fields.length !== 5 || fields.includes('')) return undefined;
  const [name = '', roles = '', color = '', description = '', folders = ''] = fields;
  return { name, roles, color, description, folders };
}
function definition(line: string): LabelDefinition | undefined {
  const fields = fieldsOf(line);
  if (fields === undefined) return undefined;
  const { name, roles, color, description, folders } = fields;
  if (
    !/^[a-z][a-z-]*(?::[a-zA-Z0-9-]+)?$/u.test(name) ||
    !/^[a-f0-9]{6}$/u.test(color) ||
    description.length > 100
  )
    return undefined;
  const axis = name.includes(':') ? name.slice(0, name.indexOf(':')) : 'flag';
  if ((axis === 'scope') !== (folders !== '-')) return undefined;
  return {
    name,
    axis,
    color,
    description,
    setBy: roles.split(' '),
    paths: folders === '-' ? [] : folders.split(', '),
  };
}

export function labelCatalog(text: string): LabelDefinition[] {
  const rows: LabelDefinition[] = [];
  const names = new Set<string>();
  for (const line of text.split('\n')) {
    if (!line.startsWith('|') || /^\|\s*(?:Label\s*\||---)/u.test(line)) continue;
    const row = definition(line);
    if (row === undefined || names.has(row.name.toLowerCase())) return [];
    names.add(row.name.toLowerCase());
    rows.push(row);
  }
  return rows;
}

export function scopesOf(catalog: readonly LabelDefinition[], files: readonly string[]): string[] {
  const scopes = new Set<string>();
  for (const file of files) {
    const path = file.replaceAll('\\', '/').replace(/^\.\//u, '');
    if (path === '' || path.startsWith('/') || path.split('/').includes('..')) continue;
    const match =
      catalog.find((row) =>
        row.paths.some((prefix) =>
          prefix.endsWith('/') ? path.startsWith(prefix) : path === prefix,
        ),
      ) ?? (!path.includes('/') ? catalog.find((row) => row.paths.includes('*')) : undefined);
    if (match) scopes.add(match.name);
  }
  return [...scopes];
}

export type LabelChange =
  | { readonly kind: 'unknown'; readonly name: string }
  | { readonly kind: 'update'; readonly previous: string; readonly label: LabelDefinition }
  | { readonly kind: 'create'; readonly label: LabelDefinition };
export function labelDrift(
  catalog: readonly LabelDefinition[],
  live: readonly RemoteLabel[],
): LabelChange[] {
  const byName = new Map(live.map((label) => [label.name.toLowerCase(), label]));
  const changes: LabelChange[] = [];
  for (const label of catalog) {
    const remote = byName.get(label.name.toLowerCase());
    if (remote === undefined) changes.push({ kind: 'create', label });
    else if (
      remote.name !== label.name ||
      remote.description !== label.description ||
      remote.color.toLowerCase() !== label.color
    )
      changes.push({ kind: 'update', previous: remote.name, label });
    byName.delete(label.name.toLowerCase());
  }
  for (const { name } of byName.values()) changes.push({ kind: 'unknown', name });
  return changes;
}

export function workLabelProblems(
  catalog: readonly LabelDefinition[],
  labels: readonly string[],
  files?: readonly string[],
): string[] {
  const problems: string[] = [];
  for (const name of labels)
    if (!catalog.some((row) => row.name === name)) problems.push(`unknown ${name}`);
  for (const axis of ['type', 'scope', 'priority', 'from', 'size', 'stage', 'wait', 'kind']) {
    const count = labels.filter((name) => name.startsWith(`${axis}:`)).length;
    if (count === 0 && ['type', 'scope', 'priority', 'from'].includes(axis))
      problems.push(`missing ${axis}`);
    if (count > 1 && axis !== 'scope') problems.push(`multiple ${axis}`);
  }
  if (files !== undefined) problems.push(...scopeProblems(catalog, labels, files));
  return problems;
}

export function scopeProblems(
  catalog: readonly LabelDefinition[],
  labels: readonly string[],
  files: readonly string[],
): string[] {
  const problems: string[] = [];
  const expected = scopesOf(catalog, files);
  for (const scope of expected) if (!labels.includes(scope)) problems.push(`missing ${scope}`);
  for (const label of labels)
    if (label.startsWith('scope:') && !expected.includes(label))
      problems.push(`unexpected ${label}`);
  for (const file of files)
    if (scopesOf(catalog, [file]).length === 0) problems.push(`unmapped ${file}`);
  return problems;
}
