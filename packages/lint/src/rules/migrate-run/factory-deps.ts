import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isFunctionNode } from '../../kit/core-ops.ts';
import { descendantsOf } from '../migrate-services/edits.ts';
import { enclosingFunction, findVariable } from './run-sync.ts';

type ScopeArgument = Parameters<SourceCode['getScope']>[0];

/** Deepest chain of constants, calls and spreads followed when looking for a factory map. */
const MAX_FACTORY_DEPTH = 4;

/** What factory-map detection reads from the rule. */
export interface FactoryEnv {
  readonly sourceCode: SourceCode;
  /** Local names the CLI importer scan reports as a factory map, or as a function that makes one (T-1361). */
  readonly hinted: ReadonlySet<string>;
}

/** Declaration node of the variable `name` visible from `from`, or undefined (also when it has several definitions). */
export function declarationOf(
  sourceCode: SourceCode,
  from: NodeRecord,
  name: string,
): NodeRecord | undefined {
  const scope = sourceCode.getScope(asNode(from) as unknown as ScopeArgument);
  const variable = findVariable(scope, name);
  const definition: unknown = variable?.defs[0]?.node;
  return variable?.defs.length === 1 && isRecord(definition) ? definition : undefined;
}

/** True for a return type annotation that is an object type whose members are all function-typed properties. */
function isFactoryMapType(annotation: unknown): boolean {
  const type = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
  if (!isRecord(type) || type['type'] !== 'TSTypeLiteral') return false;
  const members = type['members'] as readonly NodeRecord[];
  return members.length > 0 && members.every(isFunctionTypedProperty);
}

function isFunctionTypedProperty(member: NodeRecord): boolean {
  const typed = member['typeAnnotation'];
  const inner = isRecord(typed) ? typed['typeAnnotation'] : undefined;
  return (
    member['type'] === 'TSPropertySignature' &&
    isRecord(inner) &&
    inner['type'] === 'TSFunctionType'
  );
}

/** True when the function `fn` returns a factory map: by its return type, or by every `return` (or the expression body). */
function returnsFactory(fn: NodeRecord, env: FactoryEnv, depth: number): boolean {
  if (isFactoryMapType(fn['returnType'])) return true;
  const body = fn['body'];
  if (!isRecord(body)) return false;
  if (body['type'] !== 'BlockStatement') return isFactoryDeps(body, env, depth + 1);
  const returned = descendantsOf(body).filter(
    (node) => node['type'] === 'ReturnStatement' && enclosingFunction(node) === fn,
  );
  return (
    returned.length > 0 &&
    returned.every((node) => {
      const argument = node['argument'];
      return isRecord(argument) && isFactoryDeps(argument, env, depth + 1);
    })
  );
}

/** A spread of a factory map, or a property whose value is a function. */
function isFactoryProperty(property: NodeRecord, env: FactoryEnv, depth: number): boolean {
  if (property['type'] === 'SpreadElement') {
    const argument = property['argument'];
    return isRecord(argument) && isFactoryDeps(argument, env, depth + 1);
  }
  const value = property['value'];
  return property['type'] === 'Property' && isRecord(value) && isFunctionNode(value);
}

function isFactoryObject(node: NodeRecord, env: FactoryEnv, depth: number): boolean {
  const properties = node['properties'] as readonly NodeRecord[];
  return (
    properties.length > 0 && properties.every((property) => isFactoryProperty(property, env, depth))
  );
}

function isFactoryName(node: NodeRecord, env: FactoryEnv, depth: number): boolean {
  const name = String(node['name']);
  if (env.hinted.has(name)) return true;
  const declarator = declarationOf(env.sourceCode, node, name);
  const init = declarator?.['type'] === 'VariableDeclarator' ? declarator['init'] : undefined;
  return isRecord(init) && isFactoryDeps(init, env, depth + 1);
}

/** The function a declaration names: the initialiser of a declarator, or the declaration itself. */
function declaredFunction(target: NodeRecord | undefined): NodeRecord | undefined {
  const init = target?.['type'] === 'VariableDeclarator' ? target['init'] : undefined;
  const fn = isRecord(init) ? init : target;
  return fn !== undefined && isFunctionNode(fn) ? fn : undefined;
}

function isFactoryCall(node: NodeRecord, env: FactoryEnv, depth: number): boolean {
  const callee = node['callee'];
  if (!isRecord(callee) || callee['type'] !== 'Identifier') return false;
  const name = String(callee['name']);
  if (env.hinted.has(name)) return true;
  const fn = declaredFunction(declarationOf(env.sourceCode, node, name));
  return fn !== undefined && returnsFactory(fn, env, depth);
}

type FactoryCheck = (node: NodeRecord, env: FactoryEnv, depth: number) => boolean;

/** Factory-map check per node type; any other node type is not a factory map. */
const FACTORY_CHECKS: ReadonlyMap<string, FactoryCheck> = new Map([
  ['ObjectExpression', isFactoryObject],
  ['Identifier', isFactoryName],
  ['CallExpression', isFactoryCall],
]);

/**
 * True when `node` holds a factory map: an object literal of factories whose spreads are factory maps too, a name the CLI
 * hints, a const of the file that holds one, or a call of a hinted function or of a function of the file that returns one
 * (T-1351, T-1361). A spread of anything else is unknown, so the node is not taken for a factory map.
 */
export function isFactoryDeps(node: NodeRecord, env: FactoryEnv, depth = 0): boolean {
  if (depth > MAX_FACTORY_DEPTH) return false;
  const check = FACTORY_CHECKS.get(String(node['type']));
  return check !== undefined && check(node, env, depth);
}
