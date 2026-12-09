import {
  forEachChild,
  isArrowFunction,
  isBlock,
  isCallExpression,
  isFunctionDeclaration,
  isFunctionExpression,
  isIdentifier,
  isMethodDeclaration,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
  isPropertyAssignment,
  isSpreadAssignment,
} from 'typescript';
import type {
  CallExpression,
  Expression,
  Node,
  ObjectLiteralExpression,
  ParameterDeclaration,
  Statement,
} from 'typescript';
import { RUNTIME_MAKE, RUNTIME_NAMESPACE, unwrap } from './importers-modules.ts';
import type { ModuleInfo } from './importers-modules.ts';
import {
  byText,
  collect,
  definingTarget,
  definingTargetOfImport,
  namesByImporter,
} from './importers-collect.ts';

export interface ClockRuntimeHints {
  readonly exports: ReadonlyMap<string, readonly string[]>;
  readonly imports: ReadonlyMap<string, readonly string[]>;
}

function parameterNames(params: readonly ParameterDeclaration[]): ReadonlySet<string> {
  return new Set(params.flatMap((param) => (isIdentifier(param.name) ? [param.name.text] : [])));
}

function buildsRuntimeOver(body: Node, names: ReadonlySet<string>): boolean {
  let found = false;
  const visit = (node: Node): void => {
    if (found) return;
    if (isCallExpression(node) && isRuntimeMake(node)) {
      const arg = node.arguments[0];
      found = arg !== undefined && isIdentifier(arg) && names.has(arg.text);
    }
    forEachChild(node, visit);
  };
  visit(body);
  return found;
}

const isRuntimeMake = (call: CallExpression): boolean =>
  isPropertyAccessExpression(call.expression) &&
  isIdentifier(call.expression.expression) &&
  call.expression.expression.text === RUNTIME_NAMESPACE &&
  call.expression.name.text === RUNTIME_MAKE;

function declaredRuntimeFactory(module: ModuleInfo, statement: Statement): string | undefined {
  if (
    !isFunctionDeclaration(statement) ||
    statement.name === undefined ||
    statement.body === undefined
  ) {
    return undefined;
  }
  const name = statement.name.text;
  return module.exported.has(name) &&
    buildsRuntimeOver(statement.body, parameterNames(statement.parameters))
    ? name
    : undefined;
}

function isArrowRuntimeFactory(module: ModuleInfo, name: string, init: Expression): boolean {
  const value = unwrap(init);
  return (
    module.exported.has(name) &&
    isArrowFunction(value) &&
    buildsRuntimeOver(value.body, parameterNames(value.parameters))
  );
}

function runtimeFactories(module: ModuleInfo): ReadonlySet<string> {
  const found = new Set<string>();
  for (const statement of module.source.statements) {
    const name = declaredRuntimeFactory(module, statement);
    if (name !== undefined) found.add(name);
  }
  for (const [name, init] of module.variables) {
    if (isArrowRuntimeFactory(module, name, init)) found.add(name);
  }
  return found;
}

function addName(found: Map<string, Set<string>>, file: string, name: string): void {
  (found.get(file) ?? found.set(file, new Set()).get(file))?.add(name);
}

function sortedByFile(
  found: ReadonlyMap<string, ReadonlySet<string>>,
): ReadonlyMap<string, readonly string[]> {
  return new Map(
    [...found.entries()]
      .toSorted(([a], [b]) => byText(a, b))
      .map(([file, names]) => [file, [...names].toSorted(byText)]),
  );
}

const CLOCK_MARK = Object.freeze(/\b(?:Clock\.Clock|TestClock|fakeClock)\b/u);

export function scanClockRuntimeFactories(sources: ReadonlyMap<string, string>): ClockRuntimeHints {
  const { modules } = collect(sources);
  const factories = new Map<string, ReadonlySet<string>>();
  for (const [file, module] of modules) factories.set(file, runtimeFactories(module));
  const exports = new Map<string, Set<string>>();
  const imports = new Map<string, Set<string>>();
  for (const importer of modules.values()) {
    if (!CLOCK_MARK.test(importer.source.text)) continue;
    for (const [local, binding] of importer.imports) {
      const target = definingTarget(modules, binding.from, binding.name);
      if (target === undefined || factories.get(target.file)?.has(target.name) !== true) continue;
      addName(exports, target.file, target.name);
      addName(imports, importer.file, local);
    }
  }
  return { exports: sortedByFile(exports), imports: sortedByFile(imports) };
}

const MAX_FACTORY_DEPTH = 4;

const isFunctionValue = (node: Node): boolean =>
  isArrowFunction(node) || isFunctionExpression(node);

function isFactoryMapExpression(module: ModuleInfo, node: Expression, depth: number): boolean {
  const value = unwrap(node);
  if (depth > MAX_FACTORY_DEPTH) return false;
  if (isObjectLiteralExpression(value)) return isFactoryMapObject(module, value, depth);
  if (isIdentifier(value)) {
    const init = module.variables.get(value.text);
    return init !== undefined && isFactoryMapExpression(module, init, depth + 1);
  }
  return isFactoryMapCall(module, value, depth);
}

function isFactoryMapObject(
  module: ModuleInfo,
  value: ObjectLiteralExpression,
  depth: number,
): boolean {
  return (
    value.properties.length > 0 &&
    value.properties.every((property) =>
      isSpreadAssignment(property)
        ? isFactoryMapExpression(module, property.expression, depth + 1)
        : isMethodDeclaration(property) ||
          (isPropertyAssignment(property) && isFunctionValue(unwrap(property.initializer))),
    )
  );
}

function isFactoryMapCall(module: ModuleInfo, value: Expression, depth: number): boolean {
  if (!isCallExpression(value) || !isIdentifier(value.expression)) return false;
  const init = module.variables.get(value.expression.text);
  const fn = init === undefined ? undefined : unwrap(init);
  return fn !== undefined && isArrowFunction(fn) && !isBlock(fn.body)
    ? isFactoryMapExpression(module, fn.body, depth + 1)
    : false;
}

function importsFactoryMap(
  modules: ReadonlyMap<string, ModuleInfo>,
  importer: ModuleInfo,
  local: string,
): boolean {
  const target = definingTargetOfImport(modules, importer, local);
  const defining = target === undefined ? undefined : modules.get(target.file);
  const init = defining?.variables.get(target?.name ?? '');
  if (defining === undefined || init === undefined) return false;
  const value = unwrap(init);
  const factory = isArrowFunction(value) && !isBlock(value.body) ? value.body : value;
  return isFactoryMapExpression(defining, factory, 0);
}

export function scanFactoryMapImports(
  sources: ReadonlyMap<string, string>,
): ReadonlyMap<string, readonly string[]> {
  return namesByImporter(sources, (modules, importer) =>
    [...importer.imports.keys()].filter((local) => importsFactoryMap(modules, importer, local)),
  );
}
