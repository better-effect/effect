import type { SourceCode, Variable } from '@oxlint/plugins';
import {
  asNode,
  asRecord,
  identifierName,
  isHostNode,
  isRecord,
  nodesOf,
  parentOf,
  rangeOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isImportedOpBody } from '../../kit/core-callee.ts';
import { isFunctionNode, isOpBody } from '../../kit/core-ops.ts';
import type { CoreNames } from '../../kit/core-ops.ts';
import { isEffectBinding } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import type { Edit } from '../../kit/edits.ts';
import { descendantsOf } from '../migrate-services/edits.ts';
import { declaredVariablesAt, scopeAt } from '../../kit/node-guards.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

interface Member {
  readonly property: NodeRecord;
  readonly key: string;
  readonly variable: Variable;
}

export interface ContextTidy {
  readonly node: NodeRecord;
  readonly edits: readonly Edit[];
}

export interface TidyEnv {
  readonly sourceCode: SourceCode;
  readonly bindings: Bindings;
  readonly names: CoreNames;
}

function plainProperty(property: NodeRecord): { key: string; local: string } | undefined {
  if (property['type'] !== 'Property' || property['computed'] === true) return undefined;
  const key = identifierName(property['key']);
  const local = identifierName(property['value']);
  return key === undefined || local === undefined ? undefined : { key, local };
}

function contextPattern(fn: NodeRecord): NodeRecord | undefined {
  const params = nodesOf(fn['params']);
  const pattern = params[0];
  if (params.length !== 1 || pattern?.['type'] !== 'ObjectPattern') return undefined;
  return isRecord(pattern['typeAnnotation']) ? undefined : pattern;
}

interface Context {
  readonly pattern: NodeRecord;
  readonly members: readonly Member[];
}

function contextOf(sourceCode: SourceCode, fn: NodeRecord): Context | undefined {
  const pattern = contextPattern(fn);
  if (pattern === undefined) return undefined;
  const variables = declaredVariablesAt(sourceCode, fn);
  const members: Member[] = [];
  for (const property of nodesOf(pattern['properties'])) {
    const plain = plainProperty(property);
    const variable = variables.find((candidate) => candidate.name === plain?.local);
    if (plain === undefined || variable === undefined) return undefined;
    members.push({ property, key: plain.key, variable });
  }
  return { pattern, members };
}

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

function readsEffect(root: NodeRecord, bindings: Bindings): boolean {
  return descendantsOf(root).some((node) => {
    if (node['type'] !== 'Identifier' || isNameOnly(node)) return false;
    const binding = bindings.get(String(node['name']));
    return binding !== undefined && isEffectBinding(binding);
  });
}

function outermostOpBody(fn: NodeRecord, names: CoreNames): NodeRecord {
  let outermost = fn;
  for (let current = parentOf(fn); current !== undefined; current = parentOf(current)) {
    if (isFunctionNode(current) && isOpBody(current, names)) outermost = current;
  }
  return outermost;
}

function isDroppedMember(variable: Variable, env: TidyEnv): boolean {
  const definition = variable.defs[0];
  const owner: unknown = definition?.node;
  if (variable.references.length > 0 || definition?.type !== 'Parameter' || !isRecord(owner)) {
    return false;
  }
  return isOpBody(owner, env.names) && contextOf(env.sourceCode, owner) !== undefined;
}

function hidesOuterName(fn: NodeRecord, name: string, env: TidyEnv): boolean {
  const own = scopeAt(env.sourceCode, fn);
  if (own === null) return false;
  let scope = own.upper;
  while (scope !== null) {
    const found = scope.set.get(name);
    if (found !== undefined && found.defs.length > 0 && !isDroppedMember(found, env)) return true;
    scope = scope.upper;
  }
  return false;
}

function takenNames(sourceCode: SourceCode): Set<string> {
  const taken = new Set<string>();
  for (const scope of sourceCode.scopeManager.scopes) {
    for (const variable of scope.variables) taken.add(variable.name);
    for (const reference of scope.through) taken.add(reference.identifier.name);
  }
  return taken;
}

function freshName(key: string, taken: Set<string>): string {
  let counter = 2;
  while (taken.has(`${key}${String(counter)}`)) counter += 1;
  const name = `${key}${String(counter)}`;
  taken.add(name);
  return name;
}

function referenceEdits(variable: Variable, name: string): readonly Edit[] {
  return variable.references.flatMap((reference) => {
    if (!isHostNode(reference.identifier)) return [];
    const identifier = asRecord(reference.identifier);
    const parent = parentOf(identifier);
    if (
      parent?.['type'] === 'Property' &&
      parent['shorthand'] === true &&
      parent['value'] === identifier
    ) {
      return [{ range: rangeOf(parent), text: `${variable.name}: ${name}` }];
    }
    return [{ range: rangeOf(identifier), text: name }];
  });
}

function memberText(sourceCode: SourceCode, member: Member, fresh: string | undefined): string {
  return fresh === undefined
    ? sourceCode.getText(asNode(member.property))
    : `${member.key}: ${fresh}`;
}

function patternText(
  sourceCode: SourceCode,
  kept: readonly Member[],
  renames: ReadonlyMap<Member, string>,
): string {
  if (kept.length === 0) return '';
  return `{ ${kept.map((member) => memberText(sourceCode, member, renames.get(member))).join(', ')} }`;
}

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

export function opContextTidies(program: NodeRecord, env: TidyEnv): readonly ContextTidy[] {
  const settled = new Map<NodeRecord, boolean>();
  const taken = takenNames(env.sourceCode);
  const tidies: ContextTidy[] = [];
  for (const fn of descendantsOf(program)) {
    if (!isFunctionNode(fn) || !isImportedOpBody(env.sourceCode, fn, env.names)) continue;
    const context = contextOf(env.sourceCode, fn);
    const root = outermostOpBody(fn, env.names);
    const done = settled.get(root) ?? !readsEffect(root, env.bindings);
    settled.set(root, done);
    const tidy = context === undefined || !done ? undefined : tidyOf(fn, context, env, taken);
    if (tidy !== undefined) tidies.push(tidy);
  }
  return tidies;
}
