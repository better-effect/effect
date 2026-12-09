import type { Node } from '@oxlint/plugins';
import { asRecord, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isFunctionNode } from '../../kit/core-ops.ts';
import { endsInExit, isSideEffectFree, newClauseText } from '../no-nonexhaustive-switch/clauses.ts';

/** What the exhaustive default needs to know about the file: which tag each failure class carries and what each alias stands for. */
export interface TagUniverse {
  /** Failure class name to the tag string its instances carry. */
  readonly tags: ReadonlyMap<string, string>;
  /** Same-file `type X = ...` declarations without type parameters, by name. */
  readonly aliases: ReadonlyMap<string, unknown>;
}

/** The empty universe, before a file is read. */
const NO_TAGS: ReadonlyMap<string, string> = new Map();

const NO_ALIASES: ReadonlyMap<string, unknown> = new Map();

export const EMPTY_UNIVERSE: TagUniverse = Object.freeze({ tags: NO_TAGS, aliases: NO_ALIASES });

function listOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? (value as readonly unknown[]) : [];
}

function stringLiteral(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Literal' && typeof node['value'] === 'string'
    ? node['value']
    : undefined;
}

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && typeof node['name'] === 'string' ? node['name'] : undefined;
}

function declared(statement: unknown): NodeRecord | undefined {
  if (!isRecord(statement)) return undefined;
  const type = statement['type'];
  if (type === 'ExportNamedDeclaration' || type === 'ExportDefaultDeclaration') {
    return declared(statement['declaration']);
  }
  return statement;
}

/** The tag a heritage clause names: the first string argument of `Tagged('A')` / `Data.TaggedError('A')`, else undefined. */
function heritageTag(base: unknown): string | undefined {
  let current = base;
  while (isRecord(current) && current['type'] === 'CallExpression') {
    const first = stringLiteral(listOf(current['arguments'])[0]);
    if (first !== undefined) return first;
    current = current['callee'];
  }
  return undefined;
}

/** The tag of a failure class: the one its heritage names, or the class name for a bare `Data.Error`. */
function classTag(declaration: NodeRecord, name: string): string | undefined {
  const base = declaration['superClass'];
  return isRecord(base) && base['type'] === 'CallExpression' ? heritageTag(base) : name;
}

/** Tags of the top-level failure classes and the plain type aliases of the program. */
export function tagUniverse(program: Node, classes: ReadonlySet<string>): TagUniverse {
  const tags = new Map<string, string>();
  const aliases = new Map<string, unknown>();
  for (const statement of listOf(asRecord(program)['body'])) {
    const inner = declared(statement);
    const name = inner === undefined ? undefined : nameOf(inner['id']);
    if (inner === undefined || name === undefined) continue;
    if (inner['type'] === 'ClassDeclaration' && classes.has(name)) {
      const tag = classTag(inner, name);
      if (tag !== undefined) tags.set(name, tag);
    } else if (inner['type'] === 'TSTypeAliasDeclaration' && !isRecord(inner['typeParameters'])) {
      aliases.set(name, inner['typeAnnotation']);
    }
  }
  return { tags, aliases };
}

/** Union of the tag sets of `parts`, or undefined when any part is unknown. */
function unionOf(
  parts: readonly unknown[],
  universe: TagUniverse,
  seen: ReadonlySet<string>,
): ReadonlySet<string> | undefined {
  const found = new Set<string>();
  for (const part of parts) {
    const tags = tagsOfType(part, universe, seen);
    if (tags === undefined) return undefined;
    for (const tag of tags) found.add(tag);
  }
  return found.size > 0 ? found : undefined;
}

/** The tags of every class a type stands for, or undefined when any part is not a known failure class (or alias of them). */
function tagsOfType(
  type: unknown,
  universe: TagUniverse,
  seen: ReadonlySet<string>,
): ReadonlySet<string> | undefined {
  if (!isRecord(type)) return undefined;
  if (type['type'] === 'TSUnionType') return unionOf(listOf(type['types']), universe, seen);
  const name = type['type'] === 'TSTypeReference' ? nameOf(type['typeName']) : undefined;
  if (name === undefined || seen.has(name) || isRecord(type['typeArguments'])) return undefined;
  const tag = universe.tags.get(name);
  if (tag !== undefined) return new Set([tag]);
  const alias = universe.aliases.get(name);
  return alias === undefined ? undefined : tagsOfType(alias, universe, new Set([...seen, name]));
}

function typeParameterDeclares(node: NodeRecord, name: string): boolean {
  const params = node['typeParameters'];
  return listOf(isRecord(params) ? params['params'] : undefined).some(
    (param) => isRecord(param) && nameOf(param['name']) === name,
  );
}

function blockDeclares(node: NodeRecord, name: string): boolean {
  return listOf(node['type'] === 'BlockStatement' ? node['body'] : undefined).some(
    (statement) => isRecord(statement) && nameOf(statement['id']) === name,
  );
}

function typeNamesOf(type: unknown): readonly string[] {
  if (!isRecord(type)) return [];
  if (type['type'] === 'TSUnionType') return listOf(type['types']).flatMap(typeNamesOf);
  const name = type['type'] === 'TSTypeReference' ? nameOf(type['typeName']) : undefined;
  return name === undefined ? [] : [name];
}

/** The annotation of the parameter called `name` of `fn`: undefined when there is none, null when `fn` has no such parameter. */
function annotationIn(fn: NodeRecord, name: string): unknown {
  const param = listOf(fn['params']).find((item) => isRecord(item) && item['name'] === name);
  if (!isRecord(param)) return null;
  const annotation = param['typeAnnotation'];
  return isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
}

/** Every name a binding pattern (`x`, `{ a, b: c }`, `[d, ...e]`, `f = 1`) introduces. */
function patternNames(pattern: unknown): readonly string[] {
  if (!isRecord(pattern)) return [];
  switch (pattern['type']) {
    case 'Identifier':
      return [String(pattern['name'])];
    case 'ObjectPattern':
      return listOf(pattern['properties']).flatMap((item) =>
        isRecord(item) && item['type'] === 'Property'
          ? patternNames(item['value'])
          : patternNames(item),
      );
    case 'ArrayPattern':
      return listOf(pattern['elements']).flatMap(patternNames);
    case 'AssignmentPattern':
      return patternNames(pattern['left']);
    case 'RestElement':
      return patternNames(pattern['argument']);
    default:
      return [];
  }
}

/** Names a statement declares in its own scope: `const`/`let`/`var`, functions and classes. */
function declaredNames(statement: unknown): readonly string[] {
  const inner = declared(statement);
  if (inner === undefined) return [];
  if (inner['type'] === 'VariableDeclaration') {
    return listOf(inner['declarations']).flatMap((item) =>
      isRecord(item) ? patternNames(item['id']) : [],
    );
  }
  return inner['type'] === 'FunctionDeclaration' || inner['type'] === 'ClassDeclaration'
    ? patternNames(inner['id'])
    : [];
}

/** Value names that `scope` (a block, switch, catch clause or loop) binds for the code inside it. */
function scopeBinds(scope: NodeRecord): readonly string[] {
  switch (scope['type']) {
    case 'BlockStatement':
    case 'StaticBlock':
    case 'Program':
      return listOf(scope['body']).flatMap(declaredNames);
    case 'SwitchStatement':
      return listOf(scope['cases']).flatMap((clause) =>
        isRecord(clause) ? listOf(clause['consequent']).flatMap(declaredNames) : [],
      );
    case 'CatchClause':
      return patternNames(scope['param']);
    case 'ForStatement':
      return declaredNames(scope['init']);
    case 'ForInStatement':
    case 'ForOfStatement':
      return declaredNames(scope['left']);
    default:
      return [];
  }
}

/** The annotation of the nearest enclosing parameter called `name`; undefined when a local binding of that name comes first. */
function paramAnnotation(node: NodeRecord, name: string): unknown {
  for (let up = parentOf(node); up !== undefined; up = parentOf(up)) {
    const found = isFunctionNode(up) ? annotationIn(up, name) : null;
    if (found !== null) return found;
    if (scopeBinds(up).includes(name)) return undefined;
  }
  return undefined;
}

/** True when a type parameter or a local declaration around `node` takes one of `names`. */
function hidden(node: NodeRecord, names: readonly string[]): boolean {
  for (let up = parentOf(node); up !== undefined && up['type'] !== 'Program'; up = parentOf(up)) {
    const scope = up;
    if (names.some((name) => typeParameterDeclares(scope, name) || blockDeclares(scope, name))) {
      return true;
    }
  }
  return false;
}

/** Tags of every class of the type of the parameter `object` reads, or undefined when that cannot be known. */
function memberTags(object: NodeRecord, universe: TagUniverse): ReadonlySet<string> | undefined {
  const name = nameOf(object);
  const annotation = name === undefined ? undefined : paramAnnotation(object, name);
  if (annotation === undefined || hidden(object, typeNamesOf(annotation))) return undefined;
  return tagsOfType(annotation, universe, new Set());
}

/** The string labels of every `case`; undefined when a clause has a test that is not a string literal or a default exists. */
function caseLabels(clauses: readonly NodeRecord[]): ReadonlySet<string> | undefined {
  const labels = new Set<string>();
  for (const clause of clauses) {
    const label = stringLiteral(clause['test']);
    if (label === undefined) return undefined;
    labels.add(label);
  }
  return labels;
}

/** The switch statement that `member` is the discriminant of, with the object it reads. */
function switchOf(member: NodeRecord): { statement: NodeRecord; object: NodeRecord } | undefined {
  const chain = parentOf(member);
  const statement = parentOf(chain?.['type'] === 'ChainExpression' ? chain : member);
  const object = member['object'];
  return statement?.['type'] === 'SwitchStatement' && isRecord(object)
    ? { statement, object }
    : undefined;
}

/** True when `fn` is the value of a setter (`set v(x) {}`, in a class or an object literal), which cannot return a value. */
function isSetter(fn: NodeRecord): boolean {
  const owner = parentOf(fn);
  return (
    owner !== undefined &&
    (owner['type'] === 'MethodDefinition' || owner['type'] === 'Property') &&
    owner['kind'] === 'set'
  );
}

/** True when a `return <value>` placed at `node` is legal: inside a function that is not a setter, with no `static { }` block in between. */
function canReturnValue(node: NodeRecord): boolean {
  for (let up = parentOf(node); up !== undefined; up = parentOf(up)) {
    if (up['type'] === 'StaticBlock') return false;
    if (isFunctionNode(up)) return !isSetter(up);
  }
  return false;
}

/** True when every tag of the union has a label and the last clause exits inside a function. */
function closable(
  switched: { statement: NodeRecord; object: NodeRecord },
  last: NodeRecord,
  tags: ReadonlySet<string>,
  labels: ReadonlySet<string>,
): boolean {
  const { statement, object } = switched;
  return (
    canReturnValue(statement) &&
    isSideEffectFree(object) &&
    endsInExit(last) &&
    [...tags].every((tag) => labels.has(tag))
  );
}

/** The offset after the last clause and a comment that trails it on the same line (`return 3; // last`), so the comment stays on its line. */
function afterTrailingComment(source: string, end: number): number {
  const newline = source.indexOf('\n', end);
  const lineEnd = newline === -1 ? source.length : newline;
  const rest = source.slice(end, lineEnd).replace(/\r$/, '');
  return /^[ \t]*(?:\/\/.*|\/\*.*\*\/[ \t]*)$/.test(rest) ? end + rest.length : end;
}

/**
 * Where and what to insert so that the switch read by `member` (its `_tag` discriminant) ends in `default: return x satisfies never;`:
 * only when the object is a parameter annotated with failure classes of the file, every class has a `case`, no default exists,
 * and the last clause exits (so the new clause is not reached by fall-through).
 */
export function closingInsertion(
  member: NodeRecord,
  universe: TagUniverse,
  source: string,
): readonly [number, string] | undefined {
  const switched = switchOf(member);
  if (switched === undefined) return undefined;
  const { statement, object } = switched;
  const clauses = listOf(statement['cases']).filter(isRecord);
  const last = clauses[clauses.length - 1];
  const labels = caseLabels(clauses);
  const tags = memberTags(object, universe);
  if (last === undefined || labels === undefined || tags === undefined) return undefined;
  if (!closable(switched, last, tags, labels)) return undefined;
  const text = source.slice(...rangeOf(object));
  return [
    afterTrailingComment(source, rangeOf(last)[1]),
    newClauseText(source, statement, clauses, text),
  ];
}
