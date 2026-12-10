import { isRecord, parentOf, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { declaredBy } from '../../kit/effect-bindings.ts';
import { listOf } from '../../kit/node-guards.ts';
import { returnedExpressions } from '../../kit/scan.ts';
import { declaresWithin } from '../../kit/spec-scope.ts';

export type CalleeSpec =
  | { readonly kind: 'query' }
  | { readonly kind: 'errors'; readonly errors: readonly string[] }
  | { readonly kind: 'pending' };

export interface CalleeScope {
  readonly body: NodeRecord;
  readonly opImports: ReadonlySet<string> | undefined;
  readonly isEffectModule: (name: string) => boolean;
  readonly isEffectCall: (node: NodeRecord) => boolean;
  readonly isOpName: (name: string | undefined) => boolean;
}

const QUERY: CalleeSpec = Object.freeze({ kind: 'query' });
const PENDING: CalleeSpec = Object.freeze({ kind: 'pending' });

const FUNCTIONS: ReadonlySet<string> = new Set([
  'FunctionExpression',
  'FunctionDeclaration',
  'ArrowFunctionExpression',
]);

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' && typeof node['name'] === 'string'
    ? node['name']
    : undefined;
}

function programOf(from: NodeRecord): NodeRecord | undefined {
  let at: NodeRecord | undefined = from;
  while (at !== undefined && at['type'] !== 'Program') at = parentOf(at);
  return at;
}

type Binding = 'untyped-parameter' | 'typed-parameter' | 'local' | 'none';

function parameterTarget(param: NodeRecord): NodeRecord {
  if (param['type'] === 'AssignmentPattern' && isRecord(param['left'])) return param['left'];
  if (param['type'] === 'RestElement' && isRecord(param['argument'])) return param['argument'];
  return param;
}

function plainParameter(fn: NodeRecord, name: string): NodeRecord | undefined {
  for (const param of nodesOf(fn['params'])) {
    const target = parameterTarget(param);
    if (nameOf(target) === name) return target;
  }
  return undefined;
}

function bindingOf(body: NodeRecord, name: string): Binding {
  for (let at = parentOf(body); at !== undefined && at['type'] !== 'Program'; at = parentOf(at)) {
    if (!declaredBy(at).has(name)) continue;
    if (!FUNCTIONS.has(String(at['type']))) return 'local';
    const param = plainParameter(at, name);
    return param !== undefined && isRecord(param['typeAnnotation'])
      ? 'typed-parameter'
      : 'untyped-parameter';
  }
  return 'none';
}

function topLevelDeclaration(program: NodeRecord, name: string): NodeRecord | undefined {
  for (const statement of nodesOf(program['body'])) {
    const declaration =
      statement['type'] === 'ExportNamedDeclaration' && isRecord(statement['declaration'])
        ? statement['declaration']
        : statement;
    if (declaration['type'] === 'FunctionDeclaration' && nameOf(declaration['id']) === name) {
      return declaration;
    }
    if (declaration['type'] !== 'VariableDeclaration') continue;
    for (const declarator of nodesOf(declaration['declarations'])) {
      if (nameOf(declarator['id']) === name) return declarator;
    }
  }
  return undefined;
}

function importOf(program: NodeRecord, name: string): { readonly relative: boolean } | undefined {
  for (const statement of nodesOf(program['body'])) {
    if (statement['type'] !== 'ImportDeclaration') continue;
    const bound = nodesOf(statement['specifiers']).some(
      (specifier) => nameOf(specifier['local']) === name,
    );
    if (!bound) continue;
    const source = isRecord(statement['source']) ? statement['source']['value'] : undefined;
    return { relative: typeof source === 'string' && source.startsWith('.') };
  }
  return undefined;
}

function isOpDefinition(init: unknown, scope: CalleeScope): boolean {
  if (!isRecord(init) || init['type'] !== 'CallExpression') return false;
  const inner = init['callee'];
  return (
    isRecord(inner) && inner['type'] === 'CallExpression' && scope.isOpName(nameOf(inner['callee']))
  );
}

function returnTypeOf(fn: NodeRecord): NodeRecord | undefined {
  const annotation = fn['returnType'];
  const inner = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
  return isRecord(inner) ? inner : undefined;
}

function isEffectTypeName(typeName: unknown, scope: CalleeScope): boolean {
  return (
    isRecord(typeName) &&
    typeName['type'] === 'TSQualifiedName' &&
    nameOf(typeName['right']) === 'Effect' &&
    scope.isEffectModule(qualifierOf(typeName))
  );
}

function qualifierOf(typeName: NodeRecord): string {
  return nameOf(typeName['left']) ?? '';
}

function unionMembers(type: NodeRecord): readonly NodeRecord[] {
  if (type['type'] !== 'TSUnionType') return [type];
  return nodesOf(type['types']).flatMap(unionMembers);
}

function effectTypeArguments(
  fn: NodeRecord,
  scope: CalleeScope,
): readonly (NodeRecord | undefined)[] | undefined {
  const type = returnTypeOf(fn);
  if (type?.['type'] !== 'TSTypeReference') return undefined;
  if (!isEffectTypeName(type['typeName'], scope)) return undefined;
  const holder = type['typeArguments'] ?? type['typeParameters'];
  const params = isRecord(holder) && Array.isArray(holder['params']) ? holder['params'] : [];
  return listOf(params).map((param) => (isRecord(param) ? param : undefined));
}

function hasTypeParameters(fn: NodeRecord): boolean {
  const holder = fn['typeParameters'];
  return isRecord(holder) && Array.isArray(holder['params']) && holder['params'].length > 0;
}

function errorsOf(
  params: readonly (NodeRecord | undefined)[],
  text: (node: NodeRecord) => string,
): readonly string[] | undefined {
  const [, error, deps] = params;
  if (params.length === 0 || params.length > 3) return undefined;
  if (deps !== undefined && deps['type'] !== 'TSNeverKeyword') return undefined;
  if (error === undefined || error['type'] === 'TSNeverKeyword') return [];
  const members = unionMembers(error)
    .filter((member) => member['type'] !== 'TSNeverKeyword')
    .map(text);
  return [...new Set(members)];
}

function declared(
  declaration: NodeRecord,
  scope: CalleeScope,
  text: (node: NodeRecord) => string,
): CalleeSpec {
  const init = declaration['type'] === 'VariableDeclarator' ? declaration['init'] : declaration;
  if (isOpDefinition(init, scope)) return QUERY;
  if (!isRecord(init) || !FUNCTIONS.has(String(init['type'])) || init['generator'] === true) {
    return QUERY;
  }
  if (returnTypeOf(init) !== undefined) return annotated(init, scope, text);
  return returnedExpressions(init).some((value) => scope.isEffectCall(value)) ? PENDING : QUERY;
}

function annotated(
  fn: NodeRecord,
  scope: CalleeScope,
  text: (node: NodeRecord) => string,
): CalleeSpec {
  const params = effectTypeArguments(fn, scope);
  if (params === undefined || hasTypeParameters(fn)) return QUERY;
  const errors = errorsOf(params, text);
  return errors === undefined ? PENDING : { kind: 'errors', errors };
}

export function classifyCallee(
  name: string,
  scope: CalleeScope,
  text: (node: NodeRecord) => string,
): CalleeSpec {
  if (declaresWithin(scope.body, name)) return QUERY;
  const binding = bindingOf(scope.body, name);
  if (binding === 'untyped-parameter') return PENDING;
  if (binding !== 'none') return QUERY;
  const program = programOf(scope.body);
  if (program === undefined) return QUERY;
  const declaration = topLevelDeclaration(program, name);
  if (declaration !== undefined) return declared(declaration, scope, text);
  const imported = importOf(program, name);
  if (imported === undefined || scope.opImports === undefined) return QUERY;
  return !imported.relative || scope.opImports.has(name) ? QUERY : PENDING;
}
