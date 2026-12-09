import ts from 'typescript';
import {
  isArrayTypeNode,
  isImportTypeNode,
  isIntersectionTypeNode,
  isNamedTupleMember,
  isParenthesizedTypeNode,
  isTupleTypeNode,
  isTypeAliasDeclaration,
  isTypeNode,
  isTypeOperatorNode,
  isTypeReferenceNode,
  isUnionTypeNode,
} from '../airlocks/ts-nodes.ts';
import { isHidden } from '../lint-api-symbols.ts';

export type Direction = 'in' | 'out';

export type Position =
  | 'value'
  | 'return'
  | 'callback parameter'
  | 'property'
  | 'consumer type argument';

export interface Spot {
  readonly direction: Direction;
  readonly name: string;
  readonly file: string;
  readonly line: number;
  readonly position: Position;
  readonly packageName: string;
  readonly subpath: string;
  readonly exportName: string;
}

export interface BinaryPlace {
  readonly spot: Spot;
  readonly binaries: Set<string>;
}

export interface Walk {
  readonly root: string;
  readonly program: ts.Program;
  readonly checker: ts.TypeChecker;
  readonly visited: Map<ts.Type, Set<string>>;
  readonly opened: { readonly type: ts.Type; readonly direction: Direction }[];
  readonly places: Map<string, BinaryPlace>;
  readonly reached: Set<ts.Symbol>;
}

export type Origin = 'library' | 'node' | 'dependency' | 'own';

export const NODE_TYPES_SEGMENT = '/node_modules/@types/node/';

export const DEPENDENCY_SEGMENT = '/node_modules/';

const PRIVATE_NAME_PREFIX = '__#';

export function isPublicMember(property: ts.Symbol): boolean {
  if (String(property.escapedName).startsWith(PRIVATE_NAME_PREFIX)) return false;
  return !(property.declarations ?? []).some(isHidden);
}

export function originOf(walk: Walk, symbol: ts.Symbol | undefined): Origin {
  const sources = (symbol?.declarations ?? []).map((declaration) => declaration.getSourceFile());
  if (sources.some((source) => walk.program.isSourceFileDefaultLibrary(source))) return 'library';
  if (sources.some((source) => source.fileName.includes(NODE_TYPES_SEGMENT))) return 'node';
  const dependency = sources.some((source) => source.fileName.includes(DEPENDENCY_SEGMENT));
  return dependency ? 'dependency' : 'own';
}

export const ALIAS_CARRIERS: readonly ((node: ts.Node) => readonly ts.Node[])[] = Object.freeze([
  (node: ts.Node) => (isUnionTypeNode(node) || isIntersectionTypeNode(node) ? node.types : []),
  (node: ts.Node) =>
    isParenthesizedTypeNode(node) || isNamedTupleMember(node) || isTypeOperatorNode(node)
      ? [node.type]
      : [],
  (node: ts.Node) => (isArrayTypeNode(node) ? [node.elementType] : []),
  (node: ts.Node) => (isTupleTypeNode(node) ? node.elements : []),
]);

function referencedName(node: ts.Node): ts.Node | undefined {
  if (isTypeReferenceNode(node)) return node.typeName;
  return isImportTypeNode(node) ? node.qualifier : undefined;
}

function writtenArguments(node: ts.Node): readonly ts.Node[] {
  return isTypeReferenceNode(node) || isImportTypeNode(node) ? (node.typeArguments ?? []) : [];
}

function noteAlias(walk: Walk, name: ts.Node): void {
  const found = walk.checker.getSymbolAtLocation(name);
  if (found === undefined) return;
  const symbol =
    (found.flags & ts.SymbolFlags.Alias) === 0 ? found : walk.checker.getAliasedSymbol(found);
  const isAlias = (symbol.flags & ts.SymbolFlags.TypeAlias) !== 0;
  if (!isAlias || walk.reached.has(symbol) || originOf(walk, symbol) !== 'own') return;
  walk.reached.add(symbol);
  for (const declaration of symbol.declarations ?? []) {
    if (isTypeAliasDeclaration(declaration)) noteAliases(walk, declaration.type);
  }
}

export function noteAliases(walk: Walk, node: ts.Node | undefined): void {
  if (node === undefined) return;
  const name = referencedName(node);
  if (name !== undefined) noteAlias(walk, name);
  const inner = [...writtenArguments(node), ...ALIAS_CARRIERS.flatMap((carrier) => carrier(node))];
  for (const child of inner) noteAliases(walk, child);
}

function isNodeValue(value: unknown): value is ts.Node {
  return typeof value === 'object' && value !== null && 'kind' in value && 'pos' in value;
}

export function writtenType(
  declaration: ts.Node | undefined,
  key: 'type' | 'constraint' | 'default' = 'type',
): ts.TypeNode | undefined {
  if (declaration === undefined) return undefined;
  const found: unknown = Reflect.get(declaration, key);
  return isNodeValue(found) && isTypeNode(found) ? found : undefined;
}
