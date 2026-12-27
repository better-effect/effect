import { childNodes, isRecord, nodesOf, parentOf, pushChildNodes, rangeOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import type { Edit } from './edits.ts';
import { commentsIn } from './replacement-comments.ts';

export type NameUse = 'value' | 'type' | 'none';

export type SpecifierFate = 'value' | 'type' | 'drop';

function isLabel(node: NodeRecord): boolean {
  const parent = parentOf(node);
  if (parent === undefined) return false;
  if (parent['type'] === 'MemberExpression') {
    return parent['property'] === node && parent['computed'] !== true;
  }
  if (parent['type'] === 'TSQualifiedName') return parent['right'] === node;
  return (
    parent['type'] === 'Property' &&
    parent['key'] === node &&
    parent['computed'] !== true &&
    parent['shorthand'] !== true
  );
}

function isTypeName(node: NodeRecord): boolean {
  const parent = parentOf(node);
  return parent?.['type'] === 'TSTypeReference' && parent['typeName'] === node;
}

function isMention(
  node: NodeRecord,
  name: string,
  declaration: readonly [number, number],
): boolean {
  if (node['type'] !== 'Identifier' || node['name'] !== name || isLabel(node)) return false;
  const start = rangeOf(node)[0];
  return start < declaration[0] || start >= declaration[1];
}

function mentionsOf(
  nodes: readonly NodeRecord[],
  declaration: NodeRecord,
  name: string,
): readonly NodeRecord[] {
  const range = rangeOf(declaration);
  return nodes.filter((node) => isMention(node, name, range));
}

export function nameUseOf(
  nodes: readonly NodeRecord[],
  declaration: NodeRecord,
  name: string,
  replaced: (node: NodeRecord) => boolean = () => false,
): NameUse {
  const left = mentionsOf(nodes, declaration, name).filter((node) => !replaced(node));
  if (left.length === 0) return 'none';
  return left.every(isTypeName) ? 'type' : 'value';
}

function allNodes(root: NodeRecord): readonly NodeRecord[] {
  const out: NodeRecord[] = [];
  const stack = [...childNodes(root)];
  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    out.push(node);
    pushChildNodes(stack, node);
  }
  return out;
}

const BETTER_EFFECT_SCOPE = '@better-effect/';

function isBetterEffectImport(statement: NodeRecord): boolean {
  const source = statement['source'];
  return (
    statement['type'] === 'ImportDeclaration' &&
    statement['importKind'] !== 'type' &&
    isRecord(source) &&
    typeof source['value'] === 'string' &&
    source['value'].startsWith(BETTER_EFFECT_SCOPE)
  );
}

function identifiersIn(text: string): readonly string[] {
  return text.match(/[A-Za-z_$][\w$]*/g) ?? [];
}

function goesWithReplacement(
  nodes: readonly NodeRecord[],
  statement: NodeRecord,
  specifier: NodeRecord,
  replaced: readonly [number, number],
  text: string,
): boolean {
  const local = specifier['local'];
  const name = isRecord(local) && typeof local['name'] === 'string' ? local['name'] : '';
  if (specifier['type'] !== 'ImportSpecifier' || name === '') return false;
  if (identifiersIn(text).includes(name)) return false;
  const mentions = mentionsOf(nodes, statement, name);
  return (
    mentions.length > 0 &&
    mentions.every((node) => {
      const [start, end] = rangeOf(node);
      return start >= replaced[0] && end <= replaced[1];
    })
  );
}

export function replacedImportEdits(
  sourceText: string,
  program: NodeRecord,
  replaced: readonly [number, number],
  text: string,
): readonly Edit[] {
  const statements = nodesOf(program['body']).filter(isBetterEffectImport);
  if (statements.length === 0) return [];
  const nodes = allNodes(program);
  return statements.flatMap((statement) => {
    const specifiers = nodesOf(statement['specifiers']);
    const dropped = specifiers.filter((specifier) =>
      goesWithReplacement(nodes, statement, specifier, replaced, text),
    );
    const fates = new Map<NodeRecord, SpecifierFate>(dropped.map((s) => [s, 'drop']));
    return fates.size === 0 ? [] : importRewriteEdits(sourceText, statement, fates);
  });
}

interface Planned {
  readonly specifier: NodeRecord;
  readonly named: boolean;
  readonly inline: boolean;
  readonly fate: SpecifierFate;
}

function plannedOf(
  specifiers: readonly NodeRecord[],
  fates: ReadonlyMap<NodeRecord, SpecifierFate>,
): readonly Planned[] {
  return specifiers.map((specifier) => {
    const named = specifier['type'] === 'ImportSpecifier';
    const inline = named && specifier['importKind'] === 'type';
    const fate = fates.get(specifier) ?? (inline ? 'type' : 'value');
    return { specifier, named, inline, fate };
  });
}

function declarationPlan(
  declaration: NodeRecord,
  fates: ReadonlyMap<NodeRecord, SpecifierFate>,
): readonly Planned[] {
  if (declaration['importKind'] === 'type') return [];
  return plannedOf(nodesOf(declaration['specifiers']), fates);
}

function isUnchanged(entry: Planned): boolean {
  return entry.fate === (entry.inline ? 'type' : 'value');
}

function declarationRemoval(text: string, declaration: NodeRecord): Edit {
  const [start, end] = rangeOf(declaration);
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const newline = text.indexOf('\n', end);
  const lineEnd = newline < 0 ? text.length : newline + 1;
  const alone =
    text.slice(lineStart, start).trim() === '' && text.slice(end, lineEnd).trim() === '';
  return alone ? { range: [lineStart, lineEnd], text: '' } : { range: [start, end], text: '' };
}

function specifierText(text: string, entry: Planned, hoisted: boolean): string {
  const own = text.slice(...rangeOf(entry.specifier));
  if (hoisted) return entry.inline ? own.replace(/^type\s+/, '') : own;
  return entry.fate === 'type' && !entry.inline ? `type ${own}` : own;
}

function separatorOf(text: string, named: readonly Planned[]): string {
  const [first, second] = named;
  if (first === undefined || second === undefined) return ', ';
  const gap = text.slice(rangeOf(first.specifier)[1], rangeOf(second.specifier)[0]);
  return commentsIn(gap).comments.length > 0 ? ', ' : gap;
}

function namedListEdit(
  text: string,
  named: readonly Planned[],
  added: readonly string[],
  hoisted: boolean,
): Edit | undefined {
  const first = named[0];
  const last = named.at(-1);
  if (first === undefined || last === undefined) return undefined;
  const kept = named.filter((entry) => entry.fate !== 'drop');
  const parts = [...kept.map((entry) => specifierText(text, entry, hoisted)), ...added];
  const from = rangeOf(first.specifier)[0];
  const to = rangeOf(last.specifier)[1];
  if (parts.length > 0) return { range: [from, to], text: parts.join(separatorOf(text, named)) };
  const open = text.lastIndexOf(',', text.lastIndexOf('{', from));
  const close = text.indexOf('}', to);
  return { range: [open, close + 1], text: '' };
}

export function importRewriteEdits(
  text: string,
  declaration: NodeRecord,
  fates: ReadonlyMap<NodeRecord, SpecifierFate>,
  added: readonly string[] = [],
): readonly Edit[] {
  const planned = declarationPlan(declaration, fates);
  const named = planned.filter((entry) => entry.named);
  const extra = named.length > 0 ? added : [];
  if (extra.length === 0 && planned.every(isUnchanged)) return [];
  const kept = planned.filter((entry) => entry.fate !== 'drop');
  if (kept.length === 0 && extra.length === 0) return [declarationRemoval(text, declaration)];
  const hoisted = isHoisted(kept, extra);
  const list = namedListEdit(text, named, extra, hoisted);
  const edits = hoisted ? [hoistEdit(declaration)] : [];
  return list === undefined ? edits : [...edits, list];
}

function isHoisted(kept: readonly Planned[], added: readonly string[]): boolean {
  return added.length === 0 && kept.every((entry) => entry.named && entry.fate === 'type');
}

function hoistEdit(declaration: NodeRecord): Edit {
  const start = rangeOf(declaration)[0] + 'import'.length;
  return { range: [start, start], text: ' type' };
}
