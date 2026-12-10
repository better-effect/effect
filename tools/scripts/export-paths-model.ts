import { qualified } from './render-export-parse.ts';
import type { ModuleDoc } from './render-export-parse.ts';

export const WRITTEN_DISPOSITIONS: readonly string[] = Object.freeze([
  'core',
  'package',
  'new-in-be',
  'platform',
  'standard',
]);
export const REPORTED_DISPOSITIONS: readonly string[] = Object.freeze([
  'not-needed',
  'out-of-scope',
]);
export const UNDECIDED_DISPOSITIONS: readonly string[] = Object.freeze(['open', 'tooling']);
export const AUTOMATIC_FIXES: readonly string[] = Object.freeze(['auto', 'suggest']);
export const MAPPED_PACKAGE = 'effect';
export const MAPPED_ELSEWHERE: ReadonlyMap<string, readonly string[]> = new Map([
  ['NodeRuntime', Object.freeze(['platform/node/NodeRuntime', 'platform/node-shared/NodeRuntime'])],
]);

export type FindingKind = 'undecided' | 'ambiguous' | 'no-path';

export interface MappingFacts {
  readonly key: string;
  readonly fix: string;
}

export interface Finding {
  readonly kind: FindingKind;
  readonly module: string;
  readonly name: string;
  readonly disposition: string;
  readonly detail: string;
}

interface Row {
  readonly module: string;
  readonly name: string;
  readonly disposition: string;
  readonly instead: string;
  readonly kinds: readonly string[];
}

function rowsOf(docs: readonly ModuleDoc[]): readonly Row[] {
  return docs.flatMap((doc) =>
    doc.rows.map((row) => ({
      module: doc.id,
      name: qualified(doc, row.name),
      disposition: row.disposition,
      instead: row.instead,
      kinds: row.kinds,
    })),
  );
}

const exportOf = (row: Row): string => JSON.stringify([row.module, row.name]);

const isSplit = (
  targets: ReadonlyMap<string, ReadonlySet<string>>,
  row: Row,
  kind: string,
): boolean => (targets.get(JSON.stringify([row.module, row.name, kind]))?.size ?? 0) > 1;

function ambiguousNames(rows: readonly Row[]): ReadonlySet<string> {
  const targets = new Map<string, Set<string>>();
  for (const row of rows) {
    for (const kind of row.kinds) {
      const key = JSON.stringify([row.module, row.name, kind]);
      const known = targets.get(key) ?? new Set<string>();
      known.add(JSON.stringify([row.disposition, row.instead]));
      targets.set(key, known);
    }
  }
  return new Set(
    rows.filter((row) => row.kinds.some((kind) => isSplit(targets, row, kind))).map(exportOf),
  );
}

function mappedModules(name: string): readonly string[] {
  const [stem = name] = name.split('.');
  return MAPPED_ELSEWHERE.get(stem) ?? [`${MAPPED_PACKAGE}/${stem}`];
}

function missingPath(row: Row, mapping: ReadonlyMap<string, MappingFacts>): string | undefined {
  const known = mapping.get(row.name)?.fix;
  if (known === undefined) return 'no mapping row';
  const modules = mappedModules(row.name);
  if (!modules.includes(row.module)) return `the mapping row is for ${modules.join(' and ')}`;
  const rewritten = WRITTEN_DISPOSITIONS.includes(row.disposition);
  return rewritten && !AUTOMATIC_FIXES.includes(known) ? `fix ${known}` : undefined;
}

function findingOf(
  row: Row,
  mapping: ReadonlyMap<string, MappingFacts>,
  ambiguous: ReadonlySet<string>,
): Finding | undefined {
  const base = { module: row.module, name: row.name, disposition: row.disposition };
  if (UNDECIDED_DISPOSITIONS.includes(row.disposition)) {
    return { ...base, kind: 'undecided', detail: `disposition ${row.disposition}` };
  }
  if (ambiguous.has(exportOf(row))) {
    return { ...base, kind: 'ambiguous', detail: 'two different targets in one module' };
  }
  const judged = [...WRITTEN_DISPOSITIONS, ...REPORTED_DISPOSITIONS].includes(row.disposition);
  const detail = judged ? missingPath(row, mapping) : undefined;
  return detail === undefined ? undefined : { ...base, kind: 'no-path', detail };
}

export function findingsOf(
  docs: readonly ModuleDoc[],
  mapping: ReadonlyMap<string, MappingFacts>,
): readonly Finding[] {
  const rows = rowsOf(docs);
  const ambiguous = ambiguousNames(rows);
  return rows.flatMap((row) => {
    const found = findingOf(row, mapping, ambiguous);
    return found === undefined ? [] : [found];
  });
}
