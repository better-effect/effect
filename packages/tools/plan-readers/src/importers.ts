import { planBlocks, settledNames } from './plan.ts';
import { EVERY_NAME } from './repository.ts';
import type { Edge, RepositoryIndex } from './repository.ts';
import type { Reader } from './readers.ts';

const DEFAULT_NAME = 'default';

export const IMPORTERS_FIX =
  'Fix: add a file block for each importer. When a name stays compatible, write one line in "Readers" that starts with the name in backticks and says why its importers stay green.';

interface Named {
  readonly file: string;
  readonly name: string;
  readonly changed: string;
}

export interface Importer extends Reader {
  readonly name: string;
}

function changedNames(text: string, index: RepositoryIndex): readonly Named[] {
  const settled = settledNames(text);
  return planBlocks(text, index.tracked).flatMap(({ paths, names }) =>
    paths.flatMap((file) =>
      (index.exports.get(file) ?? [])
        .filter((name) => names.has(name) && !settled.has(name))
        .map((name) => ({ file, name, changed: name })),
    ),
  );
}

function passedOn(edge: Edge, named: Named): readonly Named[] {
  return edge.bindings.flatMap(({ name, as }) => {
    if (name === named.name) return [{ ...named, file: edge.from, name: as }];
    if (name !== EVERY_NAME || named.name === DEFAULT_NAME) return [];
    return [{ ...named, file: edge.from, name: as === EVERY_NAME ? named.name : as }];
  });
}

function takes(edge: Edge, named: Named): boolean {
  return edge.bindings.some(({ name }) => name === named.name || name === EVERY_NAME);
}

function edgesInto(index: RepositoryIndex): ReadonlyMap<string, readonly Edge[]> {
  const into = new Map<string, Edge[]>();
  for (const edge of index.edges) {
    const known = into.get(edge.to);
    if (known === undefined) into.set(edge.to, [edge]);
    else known.push(edge);
  }
  return into;
}

function importersOf(
  start: Named,
  into: ReadonlyMap<string, readonly Edge[]>,
): readonly Importer[] {
  const found: Importer[] = [];
  const queue = [start];
  const seen = new Set<string>();
  for (const named of queue) {
    const key = `${named.file}\0${named.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const edge of into.get(named.file) ?? []) {
      if (!takes(edge, named)) continue;
      if (edge.kind === 'reexport') queue.push(...passedOn(edge, named));
      else {
        const reason = `imports ${named.changed} from ${edge.specifier}`;
        found.push({ path: edge.from, reason, name: named.changed });
      }
    }
  }
  return found;
}

export function findImporters(text: string, index: RepositoryIndex): readonly Importer[] {
  const into = edgesInto(index);
  const found = new Map<string, Importer>();
  for (const named of changedNames(text, index)) {
    for (const importer of importersOf(named, into)) {
      const key = `${importer.path}\0${importer.name}`;
      if (!found.has(key)) found.set(key, importer);
    }
  }
  return [...found.values()].toSorted((left, right) => left.path.localeCompare(right.path, 'en'));
}
