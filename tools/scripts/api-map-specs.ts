import { err, ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { ApiMapError } from './api-map-error.ts';
import { byName, RECIPE_DRAFT_PREFIX } from './api-map-model.ts';
import type { ExportInfo, SpecEntry } from './api-map-model.ts';

const entry = (key: string, pkg: string, subpath = '.'): SpecEntry => ({
  key,
  spec: `${key}.d.ts`,
  pkg,
  subpath,
});
export const SPEC_MAP: readonly SpecEntry[] = [
  entry('core', '@better-effect/core'),
  entry('core-shim', '@better-effect/core', './shim'),
  { ...entry('core-types', '@better-effect/core'), partOf: 'core' },
  ...['schedule', 'cache', 'wire', 'test', 'schema', 'sync', 'lint'].map((name) =>
    entry(name, `@better-effect/${name}`),
  ),
  ...['codemod', 'config', 'stream', 'otel'].map((key) => ({ key, spec: `${key}.d.ts` })),
];

export function discoverEntries(
  specFiles: readonly string[],
  map: readonly SpecEntry[] = SPEC_MAP,
): Result<readonly SpecEntry[], ApiMapError> {
  const mapped = new Set(map.map((candidate) => candidate.spec));
  const unmapped = specFiles.filter((file) => file.endsWith('.d.ts') && !mapped.has(file));
  const unknown = unmapped.find((file) => !file.startsWith(RECIPE_DRAFT_PREFIX));
  if (unknown !== undefined) {
    return err(new ApiMapError({ message: `unmapped spec file ${unknown}: add it to SPEC_MAP` }));
  }
  const found = unmapped.map((file): SpecEntry => ({
    key: file.slice(0, -'.d.ts'.length),
    spec: file,
  }));
  return ok([...map, ...found].toSorted((left, right) => byName(left.key, right.key)));
}

const countOf = (entries: readonly SpecEntry[], key: string): number =>
  entries.filter((candidate) => candidate.key === key).length;

const samePackageEntry = (part: SpecEntry, whole: SpecEntry): boolean =>
  part.pkg !== undefined &&
  part.pkg === whole.pkg &&
  (part.subpath ?? '.') === (whole.subpath ?? '.');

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

export function checkParts(entries: readonly SpecEntry[]): Result<void, ApiMapError> {
  const message = entries
    .map((candidate) => relationError(candidate, entries))
    .find((found) => found !== undefined);
  return message === undefined ? ok(undefined) : err(new ApiMapError({ message }));
}

export function checkPartNames(
  entries: readonly SpecEntry[],
  exportsOf: (entry: SpecEntry) => readonly ExportInfo[],
): Result<void, ApiMapError> {
  for (const part of entries) {
    const whole = entries.find((candidate) => candidate.key === part.partOf);
    if (whole === undefined) continue;
    const listed = new Set(exportsOf(whole).map((info) => info.name));
    const unlisted = exportsOf(part).find((info) => !listed.has(info.name));
    if (unlisted !== undefined) {
      return err(
        new ApiMapError({
          message: `spec "${part.key}" lists ${unlisted.name}, which spec "${whole.key}" does not list; add it to ${whole.spec} or remove partOf`,
        }),
      );
    }
  }
  return ok(undefined);
}
