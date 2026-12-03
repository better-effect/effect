/** Which specs the API map reads, and how a spec can be a part of another one. */
import { byName } from './api-map-model.ts';
import type { ExportInfo, SpecEntry } from './api-map-model.ts';

const entry = (key: string, pkg: string, subpath = '.'): SpecEntry => ({
  key,
  spec: `${key}.d.ts`,
  pkg,
  subpath,
});
/**
 * Read from each package.json "exports": on main only the "." entry of core exists, so core/shim
 * resolves to "no entry". core-types lists part of the root entry, which has no subpath of its own
 * (DL-166). codemod, config, stream and otel have no package at all.
 */
export const SPEC_MAP: readonly SpecEntry[] = [
  entry('core', '@better-effect/core'),
  entry('core-shim', '@better-effect/core', './shim'),
  { ...entry('core-types', '@better-effect/core'), partOf: 'core' },
  ...['schedule', 'cache', 'wire', 'test', 'schema', 'sync', 'lint'].map((name) =>
    entry(name, `@better-effect/${name}`),
  ),
  ...['codemod', 'config', 'stream', 'otel'].map((key) => ({ key, spec: `${key}.d.ts` })),
];

/** Spec entries of the folder: the map plus the adapter-* recipe drafts (DL-05); any other unmapped file is an error. */
export function discoverEntries(
  specFiles: readonly string[],
  map: readonly SpecEntry[] = SPEC_MAP,
): readonly SpecEntry[] {
  const mapped = new Set(map.map((candidate) => candidate.spec));
  const found = specFiles
    .filter((file) => file.endsWith('.d.ts') && !mapped.has(file))
    .map((file): SpecEntry => {
      if (!file.startsWith('adapter-')) {
        throw new Error(`unmapped spec file ${file}: add it to SPEC_MAP`);
      }
      return { key: file.slice(0, -'.d.ts'.length), spec: file };
    });
  return [...map, ...found].sort((left, right) => byName(left.key, right.key));
}

const countOf = (entries: readonly SpecEntry[], key: string): number =>
  entries.filter((candidate) => candidate.key === key).length;

const samePackageEntry = (part: SpecEntry, whole: SpecEntry): boolean =>
  part.pkg !== undefined &&
  part.pkg === whole.pkg &&
  (part.subpath ?? '.') === (whole.subpath ?? '.');

/** Why `part` cannot be a part of the spec it names; undefined for a sound relation or no relation. */
function relationError(part: SpecEntry, entries: readonly SpecEntry[]): string | undefined {
  const { key, partOf } = part;
  if (partOf === undefined) return undefined;
  if (partOf === key) {
    return `spec "${key}" is part of itself; set partOf to the key of the spec that covers the whole entry`;
  }
  const subject = `spec "${key}" is part of "${partOf}"`;
  const own = countOf(entries, key);
  if (own > 1) {
    return `${subject}, but ${String(own)} spec entries share the key "${key}"; give every entry its own key`;
  }
  const shared = countOf(entries, partOf);
  if (shared > 1) {
    return `${subject}, a key that ${String(shared)} spec entries share; give every entry its own key`;
  }
  const whole = entries.find((candidate) => candidate.key === partOf);
  if (whole === undefined || !samePackageEntry(part, whole)) {
    return `${subject}, which is not a spec entry of the same package entry`;
  }
  return whole.partOf === undefined
    ? undefined
    : `${subject}, which is itself part of "${whole.partOf}"; set partOf to "${whole.partOf}"`;
}

/** Rejects the first broken part relation, in the order of the entries. */
export function checkParts(entries: readonly SpecEntry[]): void {
  const error = entries
    .map((candidate) => relationError(candidate, entries))
    .find((found) => found !== undefined);
  if (error !== undefined) throw new Error(error);
}

/** Rejects a part that lists a name its whole does not: no page would count that name. */
export function checkPartNames(
  entries: readonly SpecEntry[],
  exportsOf: (entry: SpecEntry) => readonly ExportInfo[],
): void {
  for (const part of entries) {
    const whole = entries.find((candidate) => candidate.key === part.partOf);
    if (whole === undefined) continue;
    const listed = new Set(exportsOf(whole).map((info) => info.name));
    const unlisted = exportsOf(part).find((info) => !listed.has(info.name));
    if (unlisted !== undefined) {
      throw new Error(
        `spec "${part.key}" lists ${unlisted.name}, which spec "${whole.key}" does not list; add it to ${whole.spec} or remove partOf`,
      );
    }
  }
}
