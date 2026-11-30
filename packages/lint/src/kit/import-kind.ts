import { childNodes, isRecord, parentOf, rangeOf } from './ast.ts';
import type { NodeRecord } from './ast.ts';
import type { Edit } from './edits.ts';

/** How a file still mentions an imported name: read as a value, named only in types, or not at all. */
export type NameUse = 'value' | 'type' | 'none';

/** What becomes of one import specifier: a value import, a type import, or nothing (it is removed). */
export type SpecifierFate = 'value' | 'type' | 'drop';

/** Whether `node` is a property label (`a.X`, `{ X: v }`, `A.X` in a type), which names no binding. */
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

/** Identifiers among `nodes` outside `declaration` that name the binding `name` (property labels left out). */
function mentionsOf(
  nodes: readonly NodeRecord[],
  declaration: NodeRecord,
  name: string,
): readonly NodeRecord[] {
  const range = rangeOf(declaration);
  return nodes.filter((node) => isMention(node, name, range));
}

/**
 * How `name` is still used outside `declaration` among `nodes`, leaving out the mentions `replaced` says a fix
 * rewrites. Only the name of a type reference counts as a type use; a `typeof X` query, an export list, `extends X`
 * and any other mention count as a value use, so such an import keeps its value form.
 */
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

/** Every descendant of `root`, in no particular order. */
function allNodes(root: NodeRecord): readonly NodeRecord[] {
  const out: NodeRecord[] = [];
  const stack = [...childNodes(root)];
  for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
    out.push(node);
    stack.push(...childNodes(node));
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

/** Identifier-like tokens of a replacement text. */
function identifiersIn(text: string): readonly string[] {
  return text.match(/[A-Za-z_$][\w$]*/g) ?? [];
}

/** Whether every mention of the specifier's name lies inside `replaced` (and there is one) while `text` does not name it. */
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

/**
 * Edits that remove the better-effect import specifiers whose every mention lies inside `replaced` when `text`, the
 * replacement, no longer names them: a fix that rewrites the last use of an intermediate form (`orElse(call, () =>
 * undefined)` becomes `settle(shield(call))`) takes its import along (T-1390). An import with no mention inside
 * `replaced`, a type import and any import from another module are never touched.
 */
export function replacedImportEdits(
  sourceText: string,
  program: NodeRecord,
  replaced: readonly [number, number],
  text: string,
): readonly Edit[] {
  const body = program['body'];
  if (!Array.isArray(body)) return [];
  const statements = (body as readonly NodeRecord[]).filter(isBetterEffectImport);
  if (statements.length === 0) return [];
  const nodes = allNodes(program);
  return statements.flatMap((statement) => {
    const specifiers = statement['specifiers'] as readonly NodeRecord[];
    const dropped = specifiers.filter((specifier) =>
      goesWithReplacement(nodes, statement, specifier, replaced, text),
    );
    const fates = new Map<NodeRecord, SpecifierFate>(dropped.map((s) => [s, 'drop']));
    return fates.size === 0 ? [] : importRewriteEdits(sourceText, statement, fates);
  });
}

/** One specifier of the declaration with its current form and the form it gets. */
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

/** The plan of a value import declaration; empty for `import type` (nothing to rewrite there). */
function declarationPlan(
  declaration: NodeRecord,
  fates: ReadonlyMap<NodeRecord, SpecifierFate>,
): readonly Planned[] {
  const specifiers = declaration['specifiers'];
  if (declaration['importKind'] === 'type' || !Array.isArray(specifiers)) return [];
  return plannedOf(specifiers as readonly NodeRecord[], fates);
}

function isUnchanged(entry: Planned): boolean {
  return entry.fate === (entry.inline ? 'type' : 'value');
}

/** The declaration and the rest of its line when nothing else is on it. */
function declarationRemoval(text: string, declaration: NodeRecord): Edit {
  const [start, end] = rangeOf(declaration);
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const newline = text.indexOf('\n', end);
  const lineEnd = newline < 0 ? text.length : newline + 1;
  const alone =
    text.slice(lineStart, start).trim() === '' && text.slice(end, lineEnd).trim() === '';
  return alone ? { range: [lineStart, lineEnd], text: '' } : { range: [start, end], text: '' };
}

/** Text of a kept named specifier: inline `type` added for a new type import, dropped when the declaration is hoisted. */
function specifierText(text: string, entry: Planned, hoisted: boolean): string {
  const own = text.slice(...rangeOf(entry.specifier));
  if (hoisted) return entry.inline ? own.replace(/^type\s+/, '') : own;
  return entry.fate === 'type' && !entry.inline ? `type ${own}` : own;
}

/** Separator of the named list as written (`, ` or a line break), so the rewritten list keeps its layout. */
function separatorOf(text: string, named: readonly Planned[]): string {
  const [first, second] = named;
  if (first === undefined || second === undefined) return ', ';
  return text.slice(rangeOf(first.specifier)[1], rangeOf(second.specifier)[0]);
}

/** Edit of the named list (first to last named specifier), or of `, { ... }` when the list empties beside a default. */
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

/**
 * Edits that give each specifier of an import declaration its fate and append `added` (value names) to the named
 * list: a specifier becomes an inline `type` specifier, or is removed (the whole declaration when nothing is left).
 * When every specifier left is a type import, the declaration becomes `import type { ... }` with no inline `type`
 * (oxlint `no-import-type-side-effects`). Specifiers without a fate keep their form. No edit when nothing changes,
 * and none for an `import type` declaration.
 */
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

/** True when every specifier left is a named type import and no value name is added. */
function isHoisted(kept: readonly Planned[], added: readonly string[]): boolean {
  return added.length === 0 && kept.every((entry) => entry.named && entry.fate === 'type');
}

/** `import {` becomes `import type {`. */
function hoistEdit(declaration: NodeRecord): Edit {
  const start = rangeOf(declaration)[0] + 'import'.length;
  return { range: [start, start], text: ' type' };
}
