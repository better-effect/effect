import { AGENTS, linksIn, ROUTES, section, TASKS } from '@better-effect/tools-process-docs';
import type { ProcessDocs } from '@better-effect/tools-process-docs';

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

export const READ_TARGET = 'read `(ai-sdlc/[^`\\s]*\\.md)`';

export function kindOf(file: string): PathNodeKind {
  if (file.startsWith(`${TASKS}/`)) return 'task';
  if (file.startsWith(`${ROUTES}/`)) return 'route';
  return 'step';
}

function lines(text: string | undefined): readonly string[] {
  return (text ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

export function stepFiles(text: string): readonly string[] {
  return lines(section(text, 'steps')).flatMap((line) => {
    const [first] = linksIn(line);
    return first === undefined ? [] : [first];
  });
}

export function branchFiles(text: string): readonly string[] {
  const found = lines(section(text, 'switch')).flatMap((line) => {
    const target = [...line.matchAll(new RegExp(READ_TARGET, 'gu'))].at(-1)?.[1];
    return target === undefined ? [] : [target];
  });
  return [...new Set(found)];
}

export function nextFiles(text: string): readonly string[] {
  return [...new Set(linksIn(section(text, 'then') ?? ''))];
}

function childFiles(kind: PathNodeKind, text: string): readonly string[] {
  if (kind === 'task') return stepFiles(text);
  return kind === 'route' ? branchFiles(text) : nextFiles(text);
}

function nodesFrom(docs: ProcessDocs, entry: string): ReadonlyMap<string, PathNode> {
  const nodes = new Map<string, PathNode>();
  const queue = [entry];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (nodes.has(file)) continue;
    const kind = kindOf(file);
    const children = childFiles(kind, docs.get(file) ?? '').filter((child) => child !== file);
    nodes.set(file, { file, kind, children });
    queue.push(...children);
  }
  return nodes;
}

export function sharedFiles(docs: ProcessDocs): readonly string[] {
  const text = docs.get(AGENTS) ?? '';
  const routed = new Set(linksIn(section(text, 'switch') ?? ''));
  return linksIn(text).filter((file) => !routed.has(file));
}

export function allowedFrom(docs: ProcessDocs, start: string): ReadonlySet<string> {
  const reached = new Set<string>([AGENTS]);
  const queue = [start, ...sharedFiles(docs)];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (reached.has(file)) continue;
    reached.add(file);
    queue.push(...linksIn(docs.get(file) ?? ''));
  }
  return reached;
}

export function expectedPath(docs: ProcessDocs, entryTask: string): ExpectedPath | undefined {
  if (!docs.has(entryTask)) return undefined;
  return {
    entry: entryTask,
    nodes: nodesFrom(docs, entryTask),
    allowed: allowedFrom(docs, entryTask),
  };
}
