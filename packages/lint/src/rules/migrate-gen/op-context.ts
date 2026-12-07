import type { SourceCode, Variable } from '@oxlint/plugins';
import { asNode, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isFunctionNode, isOpBody } from '../../kit/core-ops.ts';
import type { CoreNames } from '../../kit/core-ops.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import type { Edit } from '../../kit/edits.ts';
import { descendantsOf } from '../migrate-services/edits.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;
type ScopeNode = Parameters<SourceCode['getScope']>[0];
type DeclaredNode = Parameters<SourceCode['getDeclaredVariables']>[0];

/** One destructured member of an op context parameter: `{ key }` or `{ key: local }`. */
interface Member {
  readonly property: NodeRecord;
  readonly key: string;
  readonly variable: Variable;
}

/** The edits that tidy the context parameter of one op body, reported on `node`. */
export interface ContextTidy {
  readonly node: NodeRecord;
  readonly edits: readonly Edit[];
}

/** Everything a tidy pass reads about the file. */
export interface TidyEnv {
  readonly sourceCode: SourceCode;
  readonly bindings: Bindings;
  readonly names: CoreNames;
}

function identifierName(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

/** `key` and local name of a plain property `{ key }` / `{ key: local }`; undefined for defaults, computed keys, nested patterns. */
function plainProperty(property: NodeRecord): { key: string; local: string } | undefined {
  if (property['type'] !== 'Property' || property['computed'] === true) return undefined;
  const key = identifierName(property['key']);
  const local = identifierName(property['value']);
  return key === undefined || local === undefined ? undefined : { key, local };
}

/** The untyped object pattern that is the only parameter of `fn`, else undefined. */
function contextPattern(fn: NodeRecord): NodeRecord | undefined {
  const params = fn['params'] as readonly NodeRecord[];
  const pattern = params[0];
  if (params.length !== 1 || pattern?.['type'] !== 'ObjectPattern') return undefined;
  return isRecord(pattern['typeAnnotation']) ? undefined : pattern;
}

/** The context parameter of `fn` and its members, when every entry is plain; else undefined. */
interface Context {
  readonly pattern: NodeRecord;
  readonly members: readonly Member[];
}

/** The context parameter of `fn` and its members when every entry is plain, else undefined. */
function contextOf(sourceCode: SourceCode, fn: NodeRecord): Context | undefined {
  const pattern = contextPattern(fn);
  if (pattern === undefined) return undefined;
  const variables = sourceCode.getDeclaredVariables(asNode(fn) as unknown as DeclaredNode);
  const members: Member[] = [];
  for (const property of pattern['properties'] as readonly NodeRecord[]) {
    const plain = plainProperty(property);
    const variable = variables.find((candidate) => candidate.name === plain?.local);
    if (plain === undefined || variable === undefined) return undefined;
    members.push({ property, key: plain.key, variable });
  }
  return { pattern, members };
}

/** True when `node` is a member name, a property key or the right side of a qualified name, which reads no binding. */
function isNameOnly(node: NodeRecord): boolean {
  const parent = parentOf(node);
  if (parent === undefined || parent['computed'] === true) return false;
  const type = parent['type'];
  return (
    (type === 'MemberExpression' && parent['property'] === node) ||
    (type === 'Property' && parent['key'] === node && parent['shorthand'] !== true) ||
    (type === 'TSQualifiedName' && parent['right'] === node)
  );
}

/** True when `root` still reads an Effect binding: another rule has yet to rewrite part of it. */
function readsEffect(root: NodeRecord, bindings: Bindings): boolean {
  return descendantsOf(root).some(
    (node) =>
      node['type'] === 'Identifier' && bindings.has(String(node['name'])) && !isNameOnly(node),
  );
}

/** The outermost op body that holds `fn` (or `fn` itself). */
function outermostOpBody(fn: NodeRecord, names: CoreNames): NodeRecord {
  let outermost = fn;
  for (let current = parentOf(fn); current !== undefined; current = parentOf(current)) {
    if (isFunctionNode(current) && isOpBody(current, names)) outermost = current;
  }
  return outermost;
}

/** True when `variable` is a context member that no code reads, so its own tidy removes it. */
function isDroppedMember(variable: Variable, env: TidyEnv): boolean {
  const definition = variable.defs[0];
  const owner: unknown = definition?.node;
  if (variable.references.length > 0 || definition?.type !== 'Parameter' || !isRecord(owner)) {
    return false;
  }
  return isOpBody(owner, env.names) && contextOf(env.sourceCode, owner) !== undefined;
}

/** True when a scope around `fn` declares `name` (a context member that is dropped does not count). */
function hidesOuterName(fn: NodeRecord, name: string, env: TidyEnv): boolean {
  let scope = env.sourceCode.getScope(asNode(fn) as unknown as ScopeNode).upper;
  while (scope !== null) {
    const found = scope.set.get(name);
    if (found !== undefined && found.defs.length > 0 && !isDroppedMember(found, env)) return true;
    scope = scope.upper;
  }
  return false;
}

/** Every name the file declares or reads from the global scope; a fresh name avoids them all. */
function takenNames(sourceCode: SourceCode): Set<string> {
  const taken = new Set<string>();
  for (const scope of sourceCode.scopeManager.scopes) {
    for (const variable of scope.variables) taken.add(variable.name);
    for (const reference of scope.through) taken.add(reference.identifier.name);
  }
  return taken;
}

/** `key2`, `key3`, ...: the first one not in `taken`, which then takes it. */
function freshName(key: string, taken: Set<string>): string {
  let counter = 2;
  while (taken.has(`${key}${String(counter)}`)) counter += 1;
  const name = `${key}${String(counter)}`;
  taken.add(name);
  return name;
}

/** Edits that make every read of `variable` read `name`; a shorthand `{ use }` becomes `{ use: name }`. */
function referenceEdits(variable: Variable, name: string): readonly Edit[] {
  return variable.references.map((reference) => {
    const identifier = reference.identifier as unknown as NodeRecord;
    const parent = parentOf(identifier);
    if (
      parent?.['type'] === 'Property' &&
      parent['shorthand'] === true &&
      parent['value'] === identifier
    ) {
      return { range: rangeOf(parent), text: `${variable.name}: ${name}` };
    }
    return { range: rangeOf(identifier), text: name };
  });
}

/** Text of one kept member: as written, or `key: fresh` when it is renamed. */
function memberText(sourceCode: SourceCode, member: Member, fresh: string | undefined): string {
  return fresh === undefined
    ? sourceCode.getText(asNode(member.property))
    : `${member.key}: ${fresh}`;
}

/** Text of the context parameter with only the `kept` members, renamed ones as `key: fresh`; empty when none is kept. */
function patternText(
  sourceCode: SourceCode,
  kept: readonly Member[],
  renames: ReadonlyMap<Member, string>,
): string {
  if (kept.length === 0) return '';
  return `{ ${kept.map((member) => memberText(sourceCode, member, renames.get(member))).join(', ')} }`;
}

/** The tidy of one op body: drop members nothing reads, rename members that hide an outer name. */
function tidyOf(
  fn: NodeRecord,
  context: Context,
  env: TidyEnv,
  taken: Set<string>,
): ContextTidy | undefined {
  const { pattern, members } = context;
  const kept = members.filter((member) => member.variable.references.length > 0);
  const renames = new Map<Member, string>();
  for (const member of kept) {
    if (hidesOuterName(fn, member.variable.name, env)) {
      renames.set(member, freshName(member.key, taken));
    }
  }
  if (kept.length === members.length && renames.size === 0) return undefined;
  const edits: Edit[] = [
    { range: rangeOf(pattern), text: patternText(env.sourceCode, kept, renames) },
  ];
  for (const [member, name] of renames) edits.push(...referenceEdits(member.variable, name));
  return { node: pattern, edits };
}

/**
 * Tidies of the op context parameters in `program` (T-1391): a member the body never reads is dropped, and a member
 * that hides a name of an enclosing scope (the outer op's `use`, `fail`, `now`, ...) gets the fresh name `use2`,
 * `fail2`, ... An op tree that still reads an Effect binding is left for a later pass, because another rule may
 * still add a read of a member there.
 */
export function opContextTidies(program: NodeRecord, env: TidyEnv): readonly ContextTidy[] {
  const settled = new Map<NodeRecord, boolean>();
  const taken = takenNames(env.sourceCode);
  const tidies: ContextTidy[] = [];
  for (const fn of descendantsOf(program)) {
    if (!isFunctionNode(fn) || !isOpBody(fn, env.names)) continue;
    const context = contextOf(env.sourceCode, fn);
    const root = outermostOpBody(fn, env.names);
    const done = settled.get(root) ?? !readsEffect(root, env.bindings);
    settled.set(root, done);
    const tidy = context === undefined || !done ? undefined : tidyOf(fn, context, env, taken);
    if (tidy !== undefined) tidies.push(tidy);
  }
  return tidies;
}
