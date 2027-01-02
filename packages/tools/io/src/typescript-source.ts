import { isRecord } from '@better-effect/kernel/guards';
import { createRequire, isBuiltin } from 'node:module';
import path from 'node:path';
import ts from 'typescript';

export type NamedDeclaration =
  | ts.FunctionDeclaration
  | ts.ClassDeclaration
  | ts.InterfaceDeclaration
  | ts.TypeAliasDeclaration
  | ts.EnumDeclaration
  | ts.ModuleDeclaration;

const NAMED_DECLARATION_KINDS: readonly ts.SyntaxKind[] = Object.freeze([
  ts.SyntaxKind.FunctionDeclaration,
  ts.SyntaxKind.ClassDeclaration,
  ts.SyntaxKind.InterfaceDeclaration,
  ts.SyntaxKind.TypeAliasDeclaration,
  ts.SyntaxKind.EnumDeclaration,
  ts.SyntaxKind.ModuleDeclaration,
]);

export function isNamedDeclaration(node: ts.Node): node is NamedDeclaration {
  return NAMED_DECLARATION_KINDS.includes(node.kind);
}

export function parseSource(file: string, text: string, kind?: ts.ScriptKind): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
}

export function baseCompilerOptions(root: string): ts.CompilerOptions | undefined {
  const read = ts.readConfigFile(path.join(root, 'tsconfig.base.json'), (file) =>
    ts.sys.readFile(file),
  );
  const config: unknown = read.config;
  const raw = read.error === undefined && isRecord(config) ? config['compilerOptions'] : undefined;
  const converted = isRecord(raw) ? ts.convertCompilerOptionsFromJson(raw, root) : undefined;
  return converted === undefined || converted.errors.length > 0 ? undefined : converted.options;
}

export function programOf(
  files: readonly string[],
  options: ts.CompilerOptions,
  host?: ts.CompilerHost,
): ts.Program {
  return ts.createProgram([...files], options, host);
}

export function ambientTypeRoot(from: string): string {
  return path.dirname(path.dirname(createRequire(from).resolve('@types/node/package.json')));
}

export function unaliasedSymbol(checker: ts.TypeChecker, symbol: ts.Symbol): ts.Symbol {
  return (symbol.flags & ts.SymbolFlags.Alias) === 0 ? symbol : checker.getAliasedSymbol(symbol);
}

export function isObjectType(type: ts.Type): type is ts.ObjectType {
  return (type.flags & ts.TypeFlags.Object) !== 0;
}

export function isTypeReference(type: ts.Type): type is ts.TypeReference {
  return isObjectType(type) && (type.objectFlags & ts.ObjectFlags.Reference) !== 0;
}

export function referenceTarget(node: ts.Node): ts.Node | undefined {
  if (ts.isTypeReferenceNode(node)) return node.typeName;
  if (ts.isExpressionWithTypeArguments(node)) return node.expression;
  if (ts.isTypeQueryNode(node)) return node.exprName;
  return ts.isImportTypeNode(node) ? node.qualifier : undefined;
}

export interface BuiltinImport {
  readonly specifier: string;
  readonly file: string;
  readonly line: number;
}

function specifierOf(node: ts.Node): ts.Node | undefined {
  if (ts.isExternalModuleReference(node)) return node.expression;
  if (ts.isImportTypeNode(node)) {
    return ts.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined;
  }
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
  const loads = ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword;
  return loads ? node.arguments[0] : undefined;
}

function moduleSpecifiers(source: ts.SourceFile): readonly ts.StringLiteralLike[] {
  const nodes: ts.Node[] = [source];
  const found: ts.StringLiteralLike[] = [];
  for (const node of nodes) {
    const specifier = specifierOf(node);
    if (specifier !== undefined && ts.isStringLiteralLike(specifier)) found.push(specifier);
    ts.forEachChild(node, (child) => {
      nodes.push(child);
    });
  }
  return found;
}

function isNodeBuiltin(specifier: string): boolean {
  return specifier.startsWith('node:') || isBuiltin(specifier);
}

function relativeSource(
  checker: ts.TypeChecker,
  specifier: ts.StringLiteralLike,
): ts.SourceFile | undefined {
  const relative = specifier.text.startsWith('.');
  const symbol = relative ? checker.getSymbolAtLocation(specifier) : undefined;
  return symbol?.declarations?.find((node) => ts.isSourceFile(node));
}

export function builtinImports(program: ts.Program, entryFile: string): readonly BuiltinImport[] {
  const checker = program.getTypeChecker();
  const entry = program.getSourceFile(entryFile);
  const sources = new Set(entry === undefined ? [] : [entry]);
  const found: BuiltinImport[] = [];
  for (const source of sources) {
    for (const specifier of moduleSpecifiers(source)) {
      if (isNodeBuiltin(specifier.text)) {
        const { line } = source.getLineAndCharacterOfPosition(specifier.getStart(source));
        found.push({ specifier: specifier.text, file: source.fileName, line: line + 1 });
      }
      const next = relativeSource(checker, specifier);
      if (next !== undefined) sources.add(next);
    }
  }
  return found;
}
