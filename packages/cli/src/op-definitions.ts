import {
  JsxEmit,
  NodeFlags,
  ScriptTarget,
  SyntaxKind,
  createSourceFile,
  forEachChild,
  isBindingElement,
  isBlock,
  isCallExpression,
  isCatchClause,
  isClassDeclaration,
  isFunctionDeclaration,
  isIdentifier,
  isImportDeclaration,
  isNamedImports,
  isStringLiteral,
  isVariableStatement,
  transpileModule,
} from 'typescript';
import type {
  ArrowFunction,
  BindingName,
  BindingPattern,
  Block,
  CallExpression,
  CatchClause,
  ConstructorDeclaration,
  FunctionDeclaration,
  FunctionExpression,
  GetAccessorDeclaration,
  ImportDeclaration,
  MethodDeclaration,
  Node,
  SetAccessorDeclaration,
  SourceFile,
  Statement,
} from 'typescript';

export const OPS_SPANS_NOTE =
  'Every migrated op is named where it is defined and now records a span of that name; the old code recorded spans only where it asked for them, so with tracing on a trace holds more spans than before.';

const OP_MODULES: ReadonlySet<string> = new Set(['@better-effect/core', '@better-effect/kit/core']);

const FUNCTION_KINDS: ReadonlySet<SyntaxKind> = new Set([
  SyntaxKind.FunctionDeclaration,
  SyntaxKind.FunctionExpression,
  SyntaxKind.ArrowFunction,
  SyntaxKind.MethodDeclaration,
  SyntaxKind.Constructor,
  SyntaxKind.GetAccessor,
  SyntaxKind.SetAccessor,
]);

type ScopedFunction =
  | ArrowFunction
  | ConstructorDeclaration
  | FunctionDeclaration
  | FunctionExpression
  | GetAccessorDeclaration
  | MethodDeclaration
  | SetAccessorDeclaration;

function isScopedFunction(node: Node): node is ScopedFunction {
  return FUNCTION_KINDS.has(node.kind);
}

function hasSyntaxError(text: string, fileName: string): boolean {
  const diagnostics = transpileModule(text, {
    fileName,
    reportDiagnostics: true,
    compilerOptions: {
      target: ScriptTarget.ESNext,
      isolatedModules: true,
      jsx: JsxEmit.Preserve,
    },
  }).diagnostics;
  return (diagnostics?.length ?? 0) > 0;
}

function localOpNames(declaration: ImportDeclaration): readonly string[] {
  const from = declaration.moduleSpecifier;
  const clause = declaration.importClause;
  if (!isStringLiteral(from) || !OP_MODULES.has(from.text)) return [];
  if (clause === undefined || clause.phaseModifier === SyntaxKind.TypeKeyword) return [];
  const bindings = clause.namedBindings;
  if (bindings === undefined || !isNamedImports(bindings)) return [];
  return bindings.elements.flatMap((specifier) => {
    if (specifier.isTypeOnly) return [];
    const imported = specifier.propertyName ?? specifier.name;
    return imported.text === 'op' ? [specifier.name.text] : [];
  });
}

function importedOps(source: SourceFile): ReadonlySet<string> {
  const names = source.statements.flatMap((statement) =>
    isImportDeclaration(statement) ? localOpNames(statement) : [],
  );
  return new Set(names);
}

function patternNames(pattern: BindingPattern): readonly string[] {
  return pattern.elements.flatMap((element) =>
    isBindingElement(element) ? bindingNames(element.name) : [],
  );
}

function bindingNames(name: BindingName | undefined): readonly string[] {
  if (name === undefined) return [];
  if (isIdentifier(name)) return [name.text];
  return patternNames(name);
}

function parameterNames(node: ScopedFunction): ReadonlySet<string> {
  const names = node.parameters.flatMap((parameter) => bindingNames(parameter.name));
  return new Set(names);
}

function blockScopedNames(statement: Statement): readonly string[] {
  if (!isVariableStatement(statement)) return [];
  if ((statement.declarationList.flags & NodeFlags.BlockScoped) === 0) return [];
  return statement.declarationList.declarations.flatMap((declaration) =>
    bindingNames(declaration.name),
  );
}

function declarationNames(statement: Statement): readonly string[] {
  if (isFunctionDeclaration(statement) || isClassDeclaration(statement)) {
    return statement.name === undefined ? [] : [statement.name.text];
  }
  return blockScopedNames(statement);
}

function blockNames(block: Block): ReadonlySet<string> {
  return new Set(block.statements.flatMap(declarationNames));
}

function appliedName(node: CallExpression): string | undefined {
  const inner = node.expression;
  if (!isCallExpression(inner) || !isIdentifier(inner.expression)) return undefined;
  return inner.expression.text;
}

function isShadowed(scopes: readonly ReadonlySet<string>[], name: string): boolean {
  return scopes.some((scope) => scope.has(name));
}

function definesAt(
  node: Node,
  imported: ReadonlySet<string>,
  scopes: readonly ReadonlySet<string>[],
): boolean {
  if (!isCallExpression(node)) return false;
  const name = appliedName(node);
  return name !== undefined && imported.has(name) && !isShadowed(scopes, name);
}

function childDefines(
  node: Node,
  imported: ReadonlySet<string>,
  scopes: readonly ReadonlySet<string>[],
): boolean {
  let found = false;
  forEachChild(node, (child) => {
    if (!found && walk(child, imported, scopes)) found = true;
  });
  return found;
}

function functionDefines(
  node: ScopedFunction,
  imported: ReadonlySet<string>,
  scopes: readonly ReadonlySet<string>[],
): boolean {
  const body = node.body;
  if (body === undefined) return false;
  return walk(body, imported, [...scopes, parameterNames(node)]);
}

function catchDefines(
  node: CatchClause,
  imported: ReadonlySet<string>,
  scopes: readonly ReadonlySet<string>[],
): boolean {
  const names = new Set(bindingNames(node.variableDeclaration?.name));
  return walk(node.block, imported, [...scopes, names]);
}

function blockDefines(
  node: Block,
  imported: ReadonlySet<string>,
  scopes: readonly ReadonlySet<string>[],
): boolean {
  const names = blockNames(node);
  const next = names.size === 0 ? scopes : [...scopes, names];
  return node.statements.some((statement) => walk(statement, imported, next));
}

function walk(
  node: Node,
  imported: ReadonlySet<string>,
  scopes: readonly ReadonlySet<string>[],
): boolean {
  if (definesAt(node, imported, scopes)) return true;
  if (isScopedFunction(node)) return functionDefines(node, imported, scopes);
  if (isCatchClause(node)) return catchDefines(node, imported, scopes);
  if (isBlock(node)) return blockDefines(node, imported, scopes);
  return childDefines(node, imported, scopes);
}

export function definesOp(text: string, fileName: string): boolean {
  if (hasSyntaxError(text, fileName)) return false;
  const source = createSourceFile(fileName, text, ScriptTarget.Latest, true);
  const imported = importedOps(source);
  return imported.size > 0 && walk(source, imported, []);
}
