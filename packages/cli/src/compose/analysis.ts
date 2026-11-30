import {
  forEachChild,
  isArrowFunction,
  isCallExpression,
  isElementAccessExpression,
  isFunctionExpression,
  isIdentifier,
  isImportDeclaration,
  isMethodDeclaration,
  isNamedImports,
  isObjectBindingPattern,
  isObjectLiteralExpression,
  isParenthesizedExpression,
  isAsExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isSatisfiesExpression,
  isSpreadAssignment,
  isStringLiteral,
  isTypeLiteralNode,
  isVariableStatement,
  resolveModuleName,
  sys,
} from 'typescript';
import type {
  CallExpression,
  Expression,
  Node,
  ObjectLiteralExpression,
  Program,
  PropertyName,
  SignatureDeclaration,
  SourceFile,
  VariableDeclaration,
} from 'typescript';
import type { FactoryGraph, FactoryNode } from '../compose.ts';

/** One spread of a factory map into the layer object, resolved to its map. */
export interface MapSpread {
  /** Identifier used in the spread. */
  readonly local: string;
  readonly file: string;
  readonly nodes: readonly FactoryNode[];
}

/** Everything the compose stage reads from an entry file, without type information. */
export interface EntryAnalysis {
  readonly sf: SourceFile | undefined;
  readonly wireCall: CallExpression | undefined;
  readonly layerName: string | undefined;
  readonly layerDecl: VariableDeclaration | undefined;
  readonly spreads: readonly MapSpread[];
  readonly graph: FactoryGraph;
  /** Why the wire call cannot be composed (empty when it can). */
  readonly problem: string | undefined;
}

/** Peels parentheses, `as` and `satisfies` off an expression. */
export function unwrap(expression: Expression): Expression {
  let current = expression;
  while (
    isParenthesizedExpression(current) ||
    isAsExpression(current) ||
    isSatisfiesExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

/** Calls `visit` for the node and every descendant. */
export function walk(node: Node, visit: (node: Node) => void): void {
  visit(node);
  forEachChild(node, (child) => {
    walk(child, visit);
  });
}

/** Names of every identifier in the subtree. */
export function identifierCounts(node: Node): Map<string, number> {
  const counts = new Map<string, number>();
  walk(node, (n) => {
    if (isIdentifier(n)) counts.set(n.text, (counts.get(n.text) ?? 0) + 1);
  });
  return counts;
}

/** The top-level `const name = ...` of a file. */
export function topLevelConst(sf: SourceFile, name: string): VariableDeclaration | undefined {
  for (const statement of sf.statements) {
    if (!isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (
        isIdentifier(declaration.name) &&
        declaration.name.text === name &&
        declaration.initializer !== undefined
      ) {
        return declaration;
      }
    }
  }
  return undefined;
}

function propertyName(name: PropertyName): string | undefined {
  return isIdentifier(name) || isStringLiteral(name) ? name.text : undefined;
}

function readsOf(fn: SignatureDeclaration): readonly string[] {
  const parameter = fn.parameters[0];
  if (parameter === undefined) return [];
  const reads: string[] = [];
  const add = (name: string | undefined): void => {
    if (name !== undefined && !reads.includes(name)) reads.push(name);
  };
  if (parameter.type !== undefined && isTypeLiteralNode(parameter.type)) {
    for (const member of parameter.type.members) {
      if (member.name !== undefined) add(propertyName(member.name));
    }
  }
  if (isObjectBindingPattern(parameter.name)) {
    for (const element of parameter.name.elements) {
      add(
        element.propertyName !== undefined
          ? propertyName(element.propertyName)
          : isIdentifier(element.name)
            ? element.name.text
            : undefined,
      );
    }
  } else if (isIdentifier(parameter.name)) {
    const paramName = parameter.name.text;
    walk(fn, (n) => {
      if (
        isPropertyAccessExpression(n) &&
        isIdentifier(n.expression) &&
        n.expression.text === paramName
      ) {
        add(n.name.text);
      } else if (
        isElementAccessExpression(n) &&
        isIdentifier(n.expression) &&
        n.expression.text === paramName &&
        isStringLiteral(n.argumentExpression)
      ) {
        add(n.argumentExpression.text);
      }
    });
  }
  return reads;
}

/** The factories of a top-level const whose object literal holds only functions; undefined for anything else. */
export function factoryMap(
  declaration: VariableDeclaration,
  file: string,
): readonly FactoryNode[] | undefined {
  const initializer = declaration.initializer;
  if (initializer === undefined) return undefined;
  const literal = unwrap(initializer);
  if (!isObjectLiteralExpression(literal) || literal.properties.length === 0) return undefined;
  const nodes: FactoryNode[] = [];
  for (const property of literal.properties) {
    if (isMethodDeclaration(property)) {
      const key = propertyName(property.name);
      if (key === undefined) return undefined;
      nodes.push({ key, file, reads: readsOf(property) });
    } else if (isPropertyAssignment(property)) {
      const value = unwrap(property.initializer);
      const key = propertyName(property.name);
      if (key === undefined || !(isArrowFunction(value) || isFunctionExpression(value))) {
        return undefined;
      }
      nodes.push({ key, file, reads: readsOf(value) });
    } else {
      return undefined;
    }
  }
  return nodes;
}

function resolveImport(
  program: Program,
  sf: SourceFile,
  specifier: string,
): SourceFile | undefined {
  const resolved = resolveModuleName(
    specifier,
    sf.fileName,
    program.getCompilerOptions(),
    sys,
  ).resolvedModule;
  return resolved === undefined ? undefined : program.getSourceFile(resolved.resolvedFileName);
}

function findWireCall(sf: SourceFile): CallExpression | undefined {
  let found: CallExpression | undefined;
  walk(sf, (n) => {
    if (
      found === undefined &&
      isCallExpression(n) &&
      isIdentifier(n.expression) &&
      n.expression.text === 'wire' &&
      n.arguments[0] !== undefined &&
      isIdentifier(n.arguments[0])
    ) {
      found = n;
    }
  });
  return found;
}

/** Finds the map that one spread identifier names: a const of the entry file or a named relative import. */
function resolveSpread(program: Program, sf: SourceFile, local: string): MapSpread | string {
  let owner = sf;
  let target: VariableDeclaration | undefined = topLevelConst(sf, local);
  if (target === undefined) {
    for (const statement of sf.statements) {
      if (
        !isImportDeclaration(statement) ||
        !isStringLiteral(statement.moduleSpecifier) ||
        !statement.moduleSpecifier.text.startsWith('.') ||
        statement.importClause?.namedBindings === undefined ||
        !isNamedImports(statement.importClause.namedBindings)
      ) {
        continue;
      }
      for (const element of statement.importClause.namedBindings.elements) {
        if (element.name.text !== local) continue;
        const module = resolveImport(program, sf, statement.moduleSpecifier.text);
        if (module === undefined)
          return `\`${local}\` is imported from a file the program cannot resolve`;
        owner = module;
        target = topLevelConst(module, (element.propertyName ?? element.name).text);
      }
    }
  }
  if (target === undefined)
    return `\`${local}\` is not a const of this file or a named relative import`;
  const nodes = factoryMap(target, owner.fileName);
  if (nodes === undefined) return `\`${local}\` is not an object literal of factory functions`;
  return { local, file: owner.fileName, nodes };
}

/** Orders factories after what they read; reports the keys of one cycle when there is one. */
export function orderFactories(nodes: readonly FactoryNode[]): {
  readonly order: readonly FactoryNode[];
  readonly cycle: readonly string[];
} {
  const byKey = new Map<string, FactoryNode>();
  for (const node of nodes) byKey.set(node.key, node);
  const remaining = [...byKey.values()];
  const placed = new Set<string>();
  const order: FactoryNode[] = [];
  while (remaining.length > 0) {
    const index = remaining.findIndex((node) =>
      node.reads.every((key) => placed.has(key) || !byKey.has(key)),
    );
    if (index === -1) break;
    const [next] = remaining.splice(index, 1);
    if (next === undefined) break;
    placed.add(next.key);
    order.push(next);
  }
  if (remaining.length === 0) return { order, cycle: [] };
  return { order, cycle: findCycle(remaining, byKey) };
}

function findCycle(
  remaining: readonly FactoryNode[],
  byKey: ReadonlyMap<string, FactoryNode>,
): readonly string[] {
  const stuck = new Set(remaining.map((node) => node.key));
  const first = remaining[0];
  if (first === undefined) return [];
  const path: string[] = [];
  let key = first.key;
  while (!path.includes(key)) {
    path.push(key);
    const next = byKey.get(key)?.reads.find((read) => stuck.has(read));
    if (next === undefined) return path;
    key = next;
  }
  return path.slice(path.indexOf(key));
}

const EMPTY_GRAPH = (entry: string): FactoryGraph => ({ entry, factories: [], cycle: [] });

/** Reads an entry file: its first `wire(identifier)` call, the layer object it names and the factory maps spread into it. */
export function analyseEntry(program: Program, entry: string): EntryAnalysis {
  const sf = program.getSourceFile(entry);
  const none = (problem?: string): EntryAnalysis => ({
    sf,
    wireCall: undefined,
    layerName: undefined,
    layerDecl: undefined,
    spreads: [],
    graph: EMPTY_GRAPH(entry),
    problem,
  });
  if (sf === undefined) return none();
  const wireCall = findWireCall(sf);
  const arg = wireCall?.arguments[0];
  if (wireCall === undefined || arg === undefined || !isIdentifier(arg)) return none();
  const failed = (problem: string): EntryAnalysis => ({ ...none(problem), wireCall });
  const layerDecl = topLevelConst(sf, arg.text);
  const layer: ObjectLiteralExpression | undefined =
    layerDecl?.initializer === undefined ? undefined : asObject(unwrap(layerDecl.initializer));
  if (layerDecl === undefined || layer === undefined) {
    return failed(`\`wire(${arg.text})\` does not name a top-level const object literal`);
  }
  const spreads: MapSpread[] = [];
  for (const property of layer.properties) {
    if (!isSpreadAssignment(property) || !isIdentifier(property.expression)) {
      return failed('the layer object holds something other than spread factory maps');
    }
    const spread = resolveSpread(program, sf, property.expression.text);
    if (typeof spread === 'string') return failed(spread);
    spreads.push(spread);
  }
  const { order, cycle } = orderFactories(spreads.flatMap((spread) => spread.nodes));
  return {
    sf,
    wireCall,
    layerName: arg.text,
    layerDecl,
    spreads,
    graph: { entry, factories: order, cycle },
    problem: undefined,
  };
}

function asObject(expression: Expression): ObjectLiteralExpression | undefined {
  return isObjectLiteralExpression(expression) ? expression : undefined;
}
