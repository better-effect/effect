import { isTaskPage, linksIn, pagePattern, section } from '@better-effect/tools-process-docs';
import type { ProcessDocs, ProcessLayout, ProcessPlaces } from '@better-effect/tools-process-docs';

export type PathNodeKind = 'task' | 'route' | 'step';

export interface PathNode {
  readonly file: string;
  readonly kind: PathNodeKind;
  readonly children: readonly string[];
}

export interface ExpectedPath {
  readonly entry: string;
  readonly nodes: ReadonlyMap<string, PathNode>;
  readonly allowed: ReadonlySet<string>;
}

export const readTarget = (layout: ProcessLayout): string =>
  `read \x60(${pagePattern(layout, '[^\x60\\s]*\\.md')})\x60`;

export function kindOf(file: string, places: ProcessPlaces): PathNodeKind {
  if (isTaskPage(file, places)) return 'task';
  if (file.startsWith(`${places.routes}/`)) return 'route';
  return 'step';
}

function lines(text: string | undefined): readonly string[] {
  return (text ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

export function stepFiles(text: string, places: ProcessPlaces): readonly string[] {
  return lines(section(text, 'steps')).flatMap((line) => {
    const [first] = linksIn(line, places);
    return first === undefined ? [] : [first];
  });
}

export function branchFiles(text: string, places: ProcessPlaces): readonly string[] {
  const target = readTarget(places);
  const found = lines(section(text, 'switch')).flatMap((line) => {
    const named = [...line.matchAll(new RegExp(target, 'gu'))].at(-1)?.[1];
    return named === undefined ? [] : [named];
  });
  return [...new Set(found)];
}

export function nextFiles(text: string, places: ProcessPlaces): readonly string[] {
  return [...new Set(linksIn(section(text, 'then') ?? '', places))];
}

function childFiles(kind: PathNodeKind, text: string, places: ProcessPlaces): readonly string[] {
  if (kind === 'task') return stepFiles(text, places);
  return kind === 'route' ? branchFiles(text, places) : nextFiles(text, places);
}

function nodesFrom(
  docs: ProcessDocs,
  entry: string,
  places: ProcessPlaces,
): ReadonlyMap<string, PathNode> {
  const nodes = new Map<string, PathNode>();
  const queue = [entry];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (nodes.has(file)) continue;
    const kind = kindOf(file, places);
    const children = childFiles(kind, docs.get(file) ?? '', places).filter(
      (child) => child !== file,
    );
    nodes.set(file, { file, kind, children });
    queue.push(...children);
  }
  return nodes;
}

export function sharedFiles(docs: ProcessDocs, places: ProcessPlaces): readonly string[] {
  const text = docs.get(places.entry) ?? '';
  const routed = new Set(linksIn(section(text, 'switch') ?? '', places));
  return linksIn(text, places).filter((file) => !routed.has(file));
}

export function allowedFrom(
  docs: ProcessDocs,
  start: string,
  places: ProcessPlaces,
): ReadonlySet<string> {
  const reached = new Set<string>([places.entry]);
  const queue = [start, ...sharedFiles(docs, places)];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (reached.has(file)) continue;
    reached.add(file);
    queue.push(...linksIn(docs.get(file) ?? '', places));
  }
  return reached;
}

export function expectedPath(
  docs: ProcessDocs,
  entryTask: string,
  places: ProcessPlaces,
): ExpectedPath | undefined {
  if (!docs.has(entryTask)) return undefined;
  return {
    entry: entryTask,
    nodes: nodesFrom(docs, entryTask, places),
    allowed: allowedFrom(docs, entryTask, places),
  };
}
