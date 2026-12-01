import { childNodes, isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { declaredBy } from '../../kit/effect-bindings.ts';
import { declaresWithin } from '../../kit/spec-scope.ts';

/**
 * What the spec of an op may say about a callee read with `yield* callee(...)` (T-1580). A spec entry written as
 * `ErrorOf<ReturnType<typeof callee>>` is only sound when the callee is, or certainly becomes, an op; for a plain
 * function that returns an Effect, `Deps<...>` of it is `unknown` and fails the spec.
 */
export type CalleeSpec =
  /** Nothing special: the usual type query entries. */
  | { readonly kind: 'query' }
  /** The callee's errors are known from its declared return type: written out, no deps entry. */
  | { readonly kind: 'errors'; readonly errors: readonly string[] }
  /** Nothing is known yet: the site waits until the callee is converted. */
  | { readonly kind: 'pending' };

/** What the classifier reads from its surroundings. */
export interface CalleeScope {
  /** The generator body whose spec is being written. */
  readonly body: NodeRecord;
  /** `opImports` as given (the CLI importer scan); undefined for a plain lint run. */
  readonly opImports: ReadonlySet<string> | undefined;
  /** True when the name is bound by a local Effect import (so `Effect.Effect<...>` reads as the Effect type). */
  readonly isEffectModule: (name: string) => boolean;
  /** True when the node is a call of an Effect constructor or combinator (`Effect.succeed(...)`, `Effect.gen(...)`). */
  readonly isEffectCall: (node: NodeRecord) => boolean;
  /** The local name `op` is emitted under. */
  readonly isOpName: (name: string | undefined) => boolean;
}

const QUERY: CalleeSpec = { kind: 'query' };
const PENDING: CalleeSpec = { kind: 'pending' };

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

/** What the nearest enclosing scope that binds `name` makes of it. */
type Binding = 'untyped-parameter' | 'typed-parameter' | 'local' | 'none';

/** The parameter of `fn` that binds `name` as a plain identifier (also with a default or as a rest), if any. */
function plainParameter(fn: NodeRecord, name: string): NodeRecord | undefined {
  for (const param of fn['params'] as readonly NodeRecord[]) {
    const target =
      param['type'] === 'AssignmentPattern' && isRecord(param['left'])
        ? param['left']
        : param['type'] === 'RestElement' && isRecord(param['argument'])
          ? param['argument']
          : param;
    if (nameOf(target) === name) return target;
  }
  return undefined;
}

/**
 * Looks `name` up from the generator body outwards, as far as the program: the first scope that declares it decides
 * (a parameter of a function around the generator, the generator itself included, or a block-level local). A
 * parameter with a type annotation is typed; a destructured one has no type to read here.
 */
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

/** The top-level declaration of `name`: a `const` declarator or a function declaration. */
function topLevelDeclaration(program: NodeRecord, name: string): NodeRecord | undefined {
  for (const statement of program['body'] as readonly NodeRecord[]) {
    const declaration =
      statement['type'] === 'ExportNamedDeclaration' && isRecord(statement['declaration'])
        ? statement['declaration']
        : statement;
    if (declaration['type'] === 'FunctionDeclaration' && nameOf(declaration['id']) === name) {
      return declaration;
    }
    if (declaration['type'] !== 'VariableDeclaration') continue;
    for (const declarator of declaration['declarations'] as readonly NodeRecord[]) {
      if (nameOf(declarator['id']) === name) return declarator;
    }
  }
  return undefined;
}

/** Local names of the imports of `program` that come from a relative path, to whether the path is relative. */
function importOf(program: NodeRecord, name: string): { readonly relative: boolean } | undefined {
  for (const statement of program['body'] as readonly NodeRecord[]) {
    if (statement['type'] !== 'ImportDeclaration') continue;
    const bound = (statement['specifiers'] as readonly NodeRecord[]).some(
      (specifier) => nameOf(specifier['local']) === name,
    );
    if (!bound) continue;
    const source = isRecord(statement['source']) ? statement['source']['value'] : undefined;
    return { relative: typeof source === 'string' && source.startsWith('.') };
  }
  return undefined;
}

/** True for `op(...)(...)` and `op<S>(...)(...)`: the definition already is an op. */
function isOpDefinition(init: unknown, scope: CalleeScope): boolean {
  if (!isRecord(init) || init['type'] !== 'CallExpression') return false;
  const inner = init['callee'];
  return (
    isRecord(inner) && inner['type'] === 'CallExpression' && scope.isOpName(nameOf(inner['callee']))
  );
}

/** The type annotation node of a function's return type, or undefined. */
function returnTypeOf(fn: NodeRecord): NodeRecord | undefined {
  const annotation = fn['returnType'];
  const inner = isRecord(annotation) ? annotation['typeAnnotation'] : undefined;
  return isRecord(inner) ? inner : undefined;
}

/** True for the Effect type reference `Effect.Effect<...>`. */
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

/** Members of a union type as separate nodes; any other type is its own single member. */
function unionMembers(type: NodeRecord): readonly NodeRecord[] {
  if (type['type'] !== 'TSUnionType') return [type];
  return (type['types'] as readonly NodeRecord[]).flatMap(unionMembers);
}

/** The type arguments of a declared Effect type reference; undefined when the return type is not that type. */
function effectTypeArguments(
  fn: NodeRecord,
  scope: CalleeScope,
): readonly (NodeRecord | undefined)[] | undefined {
  const type = returnTypeOf(fn);
  if (type === undefined || type['type'] !== 'TSTypeReference') return undefined;
  if (!isEffectTypeName(type['typeName'], scope)) return undefined;
  const holder = type['typeArguments'] ?? type['typeParameters'];
  const params = isRecord(holder) && Array.isArray(holder['params']) ? holder['params'] : [];
  return params as readonly (NodeRecord | undefined)[];
}

/**
 * True when the function declares type parameters. Its declared error types may then name one of them (`E`), which does
 * not exist where the op is written, so the usual entries stay.
 */
function hasTypeParameters(fn: NodeRecord): boolean {
  const holder = fn['typeParameters'];
  return isRecord(holder) && Array.isArray(holder['params']) && holder['params'].length > 0;
}

/** The error members of declared type arguments when `R` is `never` or absent; undefined when it declares dependencies. */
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

/** The expressions a function returns: its expression body, or the `return` arguments outside nested functions. */
function returnedExpressions(fn: NodeRecord): readonly NodeRecord[] {
  const body = fn['body'];
  if (!isRecord(body)) return [];
  if (body['type'] !== 'BlockStatement') return [body];
  const found: NodeRecord[] = [];
  const visit = (node: NodeRecord): void => {
    for (const child of childNodes(node)) {
      if (FUNCTIONS.has(String(child['type']))) continue;
      if (child['type'] === 'ReturnStatement' && isRecord(child['argument'])) {
        found.push(child['argument']);
      }
      visit(child);
    }
  };
  visit(body);
  return found;
}

/**
 * What the declaration of a same-file callee says. An annotated `Effect.Effect<A, E, R>` states its errors when `R` is
 * `never` and waits otherwise; an unannotated function waits only when it visibly returns an Effect; anything else
 * (an annotation of another type, a result nobody can read) keeps the usual entries.
 */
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

/** What a declared return type says: an `Op<...>` is sound to query, `Effect.Effect<...>` states its errors or waits. */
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

/**
 * Classifies the callee `name` of a `yield* name(...)` inside the generator `scope.body`. A name the body declares keeps
 * the usual entries (T-1395 drops what is out of scope); an untyped parameter of an enclosing function waits (a typed one, or a block-level local, keeps them); a same-file
 * function is read from its definition; an import is an op when `opImports` lists it, and waits when `opImports` is
 * given and a relative import is missing from it.
 */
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
