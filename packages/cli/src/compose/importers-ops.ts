import {
  SyntaxKind,
  forEachChild,
  isArrowFunction,
  isBlock,
  isCallExpression,
  isExportAssignment,
  isExportDeclaration,
  isFunctionDeclaration,
  isFunctionExpression,
  isIdentifier,
  isImportDeclaration,
  isNamedExports,
  isNamedImports,
  isPropertyAccessExpression,
  isQualifiedName,
  isReturnStatement,
  isStringLiteral,
  isTypeReferenceNode,
} from 'typescript';
import type {
  ArrowFunction,
  ExportDeclaration,
  Expression,
  FunctionDeclaration,
  FunctionExpression,
  ImportClause,
  Node,
  Statement,
} from 'typescript';
import { resolveSpecifier, unwrap } from './importers-modules.ts';
import type { ModuleInfo } from './importers-modules.ts';
import { definingTargetOfImport, namesByImporter } from './importers-collect.ts';

const OP_BUILDER = 'op';

const BETTER_EFFECT_SCOPE = '@better-effect/';

function opNamesOf(statement: Statement): readonly string[] {
  if (!isImportDeclaration(statement) || !isStringLiteral(statement.moduleSpecifier)) return [];
  const bindings = statement.importClause?.namedBindings;
  if (!statement.moduleSpecifier.text.startsWith(BETTER_EFFECT_SCOPE)) return [];
  if (bindings === undefined || !isNamedImports(bindings)) return [];
  return bindings.elements
    .filter((element) => (element.propertyName ?? element.name).text === OP_BUILDER)
    .map((element) => element.name.text);
}

function opBuilderNames(module: ModuleInfo): ReadonlySet<string> {
  return new Set([OP_BUILDER, ...module.source.statements.flatMap(opNamesOf)]);
}

function isOpCall(builders: ReadonlySet<string>, node: Expression): boolean {
  const value = unwrap(node);
  if (!isCallExpression(value) || !isCallExpression(value.expression)) return false;
  const builder = value.expression.expression;
  return isIdentifier(builder) && builders.has(builder.text);
}

function returnedExpressions(
  fn: ArrowFunction | FunctionExpression | FunctionDeclaration,
): Expression[] {
  if (fn.body === undefined) return [];
  if (!isBlock(fn.body)) return [fn.body];
  const found: Expression[] = [];
  const visit = (node: Node): void => {
    if (isArrowFunction(node) || isFunctionExpression(node) || isFunctionDeclaration(node)) return;
    if (isReturnStatement(node) && node.expression !== undefined) found.push(node.expression);
    forEachChild(node, visit);
  };
  visit(fn.body);
  return found;
}

function functionNamed(
  module: ModuleInfo,
  name: string,
): ArrowFunction | FunctionExpression | FunctionDeclaration | undefined {
  for (const statement of module.source.statements) {
    if (isFunctionDeclaration(statement) && statement.name?.text === name) return statement;
  }
  const init = module.variables.get(name);
  const value = init === undefined ? undefined : unwrap(init);
  return value !== undefined && (isArrowFunction(value) || isFunctionExpression(value))
    ? value
    : undefined;
}

function isOpFunction(module: ModuleInfo, name: string): boolean {
  const fn = functionNamed(module, name);
  const builders = opBuilderNames(module);
  return fn !== undefined && returnedExpressions(fn).some((value) => isOpCall(builders, value));
}

export function scanOpImports(
  sources: ReadonlyMap<string, string>,
): ReadonlyMap<string, readonly string[]> {
  return namesByImporter(sources, (modules, importer) =>
    [...importer.imports.keys()].filter((local) => {
      const target = definingTargetOfImport(modules, importer, local);
      const defining = target === undefined ? undefined : modules.get(target.file);
      return defining !== undefined && target !== undefined && isOpFunction(defining, target.name);
    }),
  );
}

type FunctionNode = ArrowFunction | FunctionExpression | FunctionDeclaration;

const hasDefaultModifier = (node: Node): boolean =>
  'modifiers' in node && Array.isArray(node.modifiers)
    ? node.modifiers.some((m: Node) => m.kind === SyntaxKind.DefaultKeyword)
    : false;

function defaultFunction(module: ModuleInfo): FunctionNode | undefined {
  for (const statement of module.source.statements) {
    const found = defaultOfStatement(module, statement);
    if (found !== undefined) return found;
  }
  return undefined;
}

function defaultOfStatement(module: ModuleInfo, statement: Statement): FunctionNode | undefined {
  if (isFunctionDeclaration(statement))
    return hasDefaultModifier(statement) ? statement : undefined;
  if (isExportAssignment(statement)) {
    const value = unwrap(statement.expression);
    if (isArrowFunction(value) || isFunctionExpression(value)) return value;
    return isIdentifier(value) ? functionNamed(module, value.text) : undefined;
  }
  return isExportDeclaration(statement) ? defaultOfExportList(module, statement) : undefined;
}

function defaultOfExportList(
  module: ModuleInfo,
  statement: ExportDeclaration,
): FunctionNode | undefined {
  const clause = statement.exportClause;
  if (clause === undefined || !isNamedExports(clause) || statement.moduleSpecifier !== undefined) {
    return undefined;
  }
  const element = clause.elements.find((candidate) => candidate.name.text === 'default');
  return element === undefined
    ? undefined
    : functionNamed(module, (element.propertyName ?? element.name).text);
}

function isEffectMemberCall(node: Expression): boolean {
  const value = unwrap(node);
  return (
    isCallExpression(value) &&
    isPropertyAccessExpression(value.expression) &&
    isIdentifier(value.expression.expression) &&
    value.expression.expression.text === 'Effect'
  );
}

function isWaitingFunction(fn: FunctionNode): boolean {
  if (fn.asteriskToken !== undefined) return false;
  const type = fn.type;
  if (type !== undefined) {
    return (
      isTypeReferenceNode(type) &&
      isQualifiedName(type.typeName) &&
      type.typeName.right.text === 'Effect'
    );
  }
  return returnedExpressions(fn).some(isEffectMemberCall);
}

function relativeImportClauses(
  importer: ModuleInfo,
): readonly { readonly clause: ImportClause; readonly specifier: string }[] {
  const found: { readonly clause: ImportClause; readonly specifier: string }[] = [];
  for (const statement of importer.source.statements) {
    if (!isImportDeclaration(statement) || !isStringLiteral(statement.moduleSpecifier)) continue;
    const clause = statement.importClause;
    const specifier = statement.moduleSpecifier.text;
    const isValue = clause !== undefined && clause.phaseModifier !== SyntaxKind.TypeKeyword;
    if (isValue && specifier.startsWith('.')) found.push({ clause, specifier });
  }
  return found;
}

function relativeImportFunctions(
  modules: ReadonlyMap<string, ModuleInfo>,
  importer: ModuleInfo,
  sources: ReadonlyMap<string, string>,
): ReadonlyMap<string, FunctionNode | undefined> {
  const found = new Map<string, FunctionNode | undefined>();
  const functionOf = (name: string): FunctionNode | undefined => {
    const target = definingTargetOfImport(modules, importer, name);
    const module = target === undefined ? undefined : modules.get(target.file);
    return module === undefined || target === undefined
      ? undefined
      : functionNamed(module, target.name);
  };
  const defaultOf = (specifier: string): FunctionNode | undefined => {
    const from = resolveSpecifier(importer.file, specifier, sources);
    const module = from === undefined ? undefined : modules.get(from);
    return module === undefined ? undefined : defaultFunction(module);
  };
  for (const { clause, specifier } of relativeImportClauses(importer)) {
    if (clause.name !== undefined) found.set(clause.name.text, defaultOf(specifier));
    const bindings = clause.namedBindings;
    const elements = bindings !== undefined && isNamedImports(bindings) ? bindings.elements : [];
    for (const element of elements) {
      if (!element.isTypeOnly) found.set(element.name.text, functionOf(element.name.text));
    }
  }
  return found;
}

export function scanGenOpImports(
  sources: ReadonlyMap<string, string>,
): ReadonlyMap<string, readonly string[]> {
  return namesByImporter(sources, (modules, importer) =>
    [...relativeImportFunctions(modules, importer, sources)]
      .filter(([, fn]) => fn === undefined || !isWaitingFunction(fn))
      .map(([local]) => local),
  );
}
