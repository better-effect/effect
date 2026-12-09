import { posix } from 'node:path';
import {
  ScriptTarget,
  createSourceFile,
  forEachChild,
  isAwaitExpression,
  isCallExpression,
  isClassDeclaration,
  isExportAssignment,
  isExportDeclaration,
  isQualifiedName,
  isTypeReferenceNode,
  isArrowFunction,
  isBlock,
  isFunctionDeclaration,
  isFunctionExpression,
  isMethodDeclaration,
  isPropertyAssignment,
  isIdentifier,
  isImportDeclaration,
  isNamedExports,
  isNamedImports,
  isNamespaceImport,
  isObjectLiteralExpression,
  isParenthesizedExpression,
  isPropertyDeclaration,
  isPropertyAccessExpression,
  isReturnStatement,
  isSpreadAssignment,
  isStringLiteral,
  isVariableDeclaration,
  isVariableStatement,
  isYieldExpression,
  SyntaxKind,
  transpileModule,
} from 'typescript';
import type {
  ArrowFunction,
  FunctionDeclaration,
  FunctionExpression,
  Block,
  CallExpression,
  ClassDeclaration,
  ClassElement,
  ParameterDeclaration,
  ExportDeclaration,
  ExportSpecifier,
  ImportClause,
  Expression,
  ImportDeclaration,
  NamedImportBindings,
  Node,
  ObjectLiteralExpression,
  PropertyDeclaration,
  SourceFile,
  Statement,
  VariableStatement,
} from 'typescript';
import type { RuleHints } from '@better-effect/lint';

export const MAX_ALIAS_DEPTH = 8;

const PROVIDE_CALLEE = 'provide';
const RUN_CALLEE = 'run';
const USE_CALLEE = 'use';
const CACHE_NAMESPACE = 'Cache';
const CACHE_MAKE_PREFIX = 'make';
const MEMO_FUNCTION = 'memo';

const LAYER_NAMESPACE = 'Layer';
const LAYER_MERGE_MEMBERS: ReadonlySet<string> = new Set([
  'mergeAll',
  'merge',
  'provide',
  'provideMerge',
]);
const LAYER_SUCCEED = 'succeed';
const RUNTIME_NAMESPACE = 'ManagedRuntime';
const RUNTIME_MAKE = 'make';

const CONTEXT_NAMESPACE = 'Context';
const SERVICE_BASES: ReadonlySet<string> = new Set(['Service', 'Tag', 'Reference']);

const EXTENSIONS = Object.freeze(['.ts', '.tsx', '.mts', '.cts'] as const);

interface Target {
  readonly file: string;
  readonly name: string;
}

interface Reexport {
  readonly from: string;
  readonly name: string;
}

interface ModuleInfo {
  readonly file: string;
  readonly source: SourceFile;
  readonly exported: Set<string>;
  readonly caches: Set<string>;
  readonly reexports: Map<string, Reexport>;
  readonly stars: string[];
  readonly imports: Map<string, { readonly from: string; readonly name: string }>;
  readonly namespaces: Map<string, string>;
  readonly variables: Map<string, Expression>;
  readonly services: Map<string, readonly string[]>;
}

const isParsable = (file: string, text: string): boolean =>
  transpileModule(text, {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: {
      target: ScriptTarget.ESNext,
      noResolve: true,
      isolatedModules: true,
    },
  }).diagnostics?.length === 0;

function resolveSpecifier(
  from: string,
  specifier: string,
  sources: ReadonlyMap<string, string>,
): string | undefined {
  if (!specifier.startsWith('.')) return undefined;
  const joined = posix.join(posix.dirname(from), specifier);
  const bare = joined.replace(/\.(?:[cm]?js|jsx|[cm]?ts|tsx)$/u, '');
  const candidates = [
    joined,
    ...EXTENSIONS.map((ext) => `${bare}${ext}`),
    ...EXTENSIONS.map((ext) => posix.join(joined, `index${ext}`)),
  ];
  return candidates.find((candidate) => sources.has(candidate));
}

const unwrap = (node: Expression): Expression =>
  isParenthesizedExpression(node) || isAwaitExpression(node) ? unwrap(node.expression) : node;

const isCacheConstruction = (init: Expression): boolean => {
  const node = unwrap(init);
  if (!isCallExpression(node)) return false;
  const callee = node.expression;
  if (isIdentifier(callee)) return callee.text === MEMO_FUNCTION;
  return (
    isPropertyAccessExpression(callee) &&
    isIdentifier(callee.expression) &&
    callee.expression.text === CACHE_NAMESPACE &&
    callee.name.text.startsWith(CACHE_MAKE_PREFIX)
  );
};

const hasExportModifier = (node: Node): boolean =>
  'modifiers' in node && Array.isArray(node.modifiers)
    ? node.modifiers.some((m: Node) => m.kind === SyntaxKind.ExportKeyword)
    : false;

function collectVariables(node: Node, into: Map<string, Expression>): void {
  if (isVariableDeclaration(node) && isIdentifier(node.name) && node.initializer !== undefined) {
    if (!into.has(node.name.text)) into.set(node.name.text, node.initializer);
  }
  forEachChild(node, (child) => {
    collectVariables(child, into);
  });
}

const hasStaticModifier = (node: Node): boolean =>
  'modifiers' in node && Array.isArray(node.modifiers)
    ? node.modifiers.some((m: Node) => m.kind === SyntaxKind.StaticKeyword)
    : false;

const isStaticLayerCall = (init: Expression | undefined): boolean => {
  if (init === undefined) return false;
  const call = unwrap(init);
  return (
    isCallExpression(call) &&
    isPropertyAccessExpression(call.expression) &&
    isIdentifier(call.expression.expression) &&
    call.expression.expression.text === LAYER_NAMESPACE &&
    call.arguments[0]?.kind === SyntaxKind.ThisKeyword
  );
};

function isServiceBase(base: Expression | undefined): boolean {
  if (base === undefined || !isCallExpression(base)) return false;
  const head = base.expression;
  const constructor = isCallExpression(head) ? head.expression : undefined;
  return (
    constructor !== undefined &&
    isPropertyAccessExpression(constructor) &&
    isIdentifier(constructor.expression) &&
    constructor.expression.text === CONTEXT_NAMESPACE &&
    SERVICE_BASES.has(constructor.name.text)
  );
}

function isStaticLayerMember(member: ClassElement): member is PropertyDeclaration {
  return (
    isPropertyDeclaration(member) &&
    hasStaticModifier(member) &&
    isIdentifier(member.name) &&
    isStaticLayerCall(member.initializer)
  );
}

function staticLayerNames(declaration: ClassDeclaration): readonly string[] {
  const statics: string[] = [];
  for (const member of declaration.members) {
    if (!isStaticLayerMember(member) || !isIdentifier(member.name)) return [];
    statics.push(member.name.text);
  }
  return statics;
}

function readServiceClass(
  declaration: ClassDeclaration,
  into: Map<string, readonly string[]>,
): void {
  const name = declaration.name?.text;
  const base = declaration.heritageClauses?.find(
    (clause) => clause.token === SyntaxKind.ExtendsKeyword,
  )?.types[0]?.expression;
  if (name === undefined || !isServiceBase(base)) return;
  into.set(name, staticLayerNames(declaration));
}

function recordBindings(
  info: ModuleInfo,
  bindings: NamedImportBindings | undefined,
  from: string,
): void {
  if (bindings === undefined) return;
  if (isNamespaceImport(bindings)) {
    info.namespaces.set(bindings.name.text, from);
    return;
  }
  if (!isNamedImports(bindings)) return;
  for (const element of bindings.elements) {
    if (element.isTypeOnly) continue;
    info.imports.set(element.name.text, {
      from,
      name: (element.propertyName ?? element.name).text,
    });
  }
}

function readImport(
  info: ModuleInfo,
  statement: ImportDeclaration,
  specifier: string,
  sources: ReadonlyMap<string, string>,
): void {
  const clause = statement.importClause;
  const from = resolveSpecifier(info.file, specifier, sources);
  if (clause === undefined || clause.phaseModifier === SyntaxKind.TypeKeyword) return;
  if (from !== undefined) recordBindings(info, clause.namedBindings, from);
}

function readNamedExport(
  info: ModuleInfo,
  element: ExportSpecifier,
  from: string | undefined,
  isLocal: boolean,
): void {
  if (element.isTypeOnly) return;
  const exportedName = element.name.text;
  const localName = (element.propertyName ?? element.name).text;
  if (!isLocal) {
    if (from !== undefined) info.reexports.set(exportedName, { from, name: localName });
    return;
  }
  info.exported.add(exportedName);
  const init = info.variables.get(localName);
  if (init !== undefined && isCacheConstruction(init)) info.caches.add(exportedName);
}

function readExport(
  info: ModuleInfo,
  statement: ExportDeclaration,
  sources: ReadonlyMap<string, string>,
): void {
  const specifier = statement.moduleSpecifier;
  const from =
    specifier !== undefined && isStringLiteral(specifier)
      ? resolveSpecifier(info.file, specifier.text, sources)
      : undefined;
  const clause = statement.exportClause;
  if (statement.isTypeOnly) return;
  if (clause === undefined) {
    if (from !== undefined) info.stars.push(from);
    return;
  }
  if (!isNamedExports(clause)) return;
  for (const element of clause.elements)
    readNamedExport(info, element, from, specifier === undefined);
}

function readExportedVariables(info: ModuleInfo, statement: VariableStatement): void {
  for (const declaration of statement.declarationList.declarations) {
    if (!isIdentifier(declaration.name)) continue;
    info.exported.add(declaration.name.text);
    if (declaration.initializer !== undefined && isCacheConstruction(declaration.initializer)) {
      info.caches.add(declaration.name.text);
    }
  }
}

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && 'kind' in value && typeof value.kind === 'number';

function readExportedName(info: ModuleInfo, statement: Statement): void {
  if (!hasExportModifier(statement) || !('name' in statement)) return;
  const name: unknown = statement.name;
  if (isNode(name) && isIdentifier(name)) info.exported.add(name.text);
}

function readStatement(
  info: ModuleInfo,
  statement: Statement,
  sources: ReadonlyMap<string, string>,
): void {
  if (isClassDeclaration(statement)) readServiceClass(statement, info.services);
  if (isImportDeclaration(statement) && isStringLiteral(statement.moduleSpecifier)) {
    readImport(info, statement, statement.moduleSpecifier.text, sources);
  } else if (isExportDeclaration(statement)) {
    readExport(info, statement, sources);
  } else if (isVariableStatement(statement) && hasExportModifier(statement)) {
    readExportedVariables(info, statement);
  } else {
    readExportedName(info, statement);
  }
}

function readModule(file: string, text: string, sources: ReadonlyMap<string, string>): ModuleInfo {
  const source = createSourceFile(file, text, ScriptTarget.ESNext, true);
  const info: ModuleInfo = {
    file,
    source,
    exported: new Set(),
    caches: new Set(),
    reexports: new Map(),
    stars: [],
    imports: new Map(),
    namespaces: new Map(),
    variables: new Map(),
    services: new Map(),
  };
  collectVariables(source, info.variables);
  for (const statement of source.statements) readStatement(info, statement, sources);
  return info;
}

function definingTarget(
  modules: ReadonlyMap<string, ModuleInfo>,
  file: string,
  name: string,
  seen: ReadonlySet<string> = new Set(),
): Target | undefined {
  const key = `${file}\u0000${name}`;
  const module = modules.get(file);
  if (module === undefined || seen.has(key)) return undefined;
  const next = new Set(seen).add(key);
  const reexport = module.reexports.get(name);
  if (reexport !== undefined) return definingTarget(modules, reexport.from, reexport.name, next);
  if (module.exported.has(name)) return { file, name };
  for (const star of module.stars) {
    const found = definingTarget(modules, star, name, next);
    if (found !== undefined) return found;
  }
  return undefined;
}

function importedTarget(
  modules: ReadonlyMap<string, ModuleInfo>,
  importer: ModuleInfo,
  node: Expression,
): Target | undefined {
  const target = unwrap(node);
  if (isIdentifier(target)) {
    const binding = importer.imports.get(target.text);
    return binding === undefined ? undefined : definingTarget(modules, binding.from, binding.name);
  }
  if (isPropertyAccessExpression(target) && isIdentifier(target.expression)) {
    const from = importer.namespaces.get(target.expression.text);
    return from === undefined ? undefined : definingTarget(modules, from, target.name.text);
  }
  return undefined;
}

function providedTargets(
  modules: ReadonlyMap<string, ModuleInfo>,
  importer: ModuleInfo,
  node: Expression,
  depth: number,
): readonly Target[] {
  const value = unwrap(node);
  if (isCallExpression(value)) {
    const target = importedTarget(modules, importer, value.expression);
    return target === undefined ? [] : [target];
  }
  if (isObjectLiteralExpression(value)) {
    return value.properties.flatMap((property) =>
      isSpreadAssignment(property)
        ? providedTargets(modules, importer, property.expression, depth)
        : [],
    );
  }
  if (isIdentifier(value) && depth < MAX_ALIAS_DEPTH) {
    const init = importer.variables.get(value.text);
    return init === undefined ? [] : providedTargets(modules, importer, init, depth + 1);
  }
  return [];
}

const calleeName = (call: Expression): string | undefined => {
  const callee = unwrap(call);
  if (isIdentifier(callee)) return callee.text;
  return isPropertyAccessExpression(callee) ? callee.name.text : undefined;
};

type HintSets = { provided: Set<string>; memos: Set<string> };

interface Collected {
  readonly sets: Map<string, HintSets>;
  readonly reads: Map<string, Set<string>>;
}

function depsArgument(name: string | undefined, call: CallExpression): Expression | undefined {
  if (name === PROVIDE_CALLEE) return call.arguments.at(-1);
  return name === RUN_CALLEE ? call.arguments[1] : undefined;
}

function scanImporter(
  modules: ReadonlyMap<string, ModuleInfo>,
  importer: ModuleInfo,
  into: Collected,
): void {
  const add = (target: Target, kind: keyof HintSets): void => {
    const sets = into.sets.get(target.file) ?? {
      provided: new Set<string>(),
      memos: new Set<string>(),
    };
    sets[kind].add(target.name);
    into.sets.set(target.file, sets);
  };
  const addMemo = (read: Expression): void => {
    const target = importedTarget(modules, importer, read);
    if (target === undefined || modules.get(target.file)?.caches.has(target.name) !== true) return;
    add(target, 'memos');
    const local = unwrap(read);
    if (isIdentifier(local)) {
      const names = into.reads.get(importer.file) ?? new Set<string>();
      names.add(local.text);
      into.reads.set(importer.file, names);
    }
  };
  const visitCall = (node: CallExpression): void => {
    const name = calleeName(node.expression);
    const deps = depsArgument(name, node);
    if (deps !== undefined) {
      for (const target of providedTargets(modules, importer, deps, 0)) add(target, 'provided');
    }
    const read = name === USE_CALLEE ? node.arguments[0] : undefined;
    if (read !== undefined) addMemo(read);
  };
  const visit = (node: Node): void => {
    if (isCallExpression(node)) {
      visitCall(node);
    } else if (isYieldExpression(node) && node.asteriskToken !== undefined && node.expression) {
      addMemo(node.expression);
    }
    forEachChild(node, visit);
  };
  visit(importer.source);
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function scanImporters(
  sources: ReadonlyMap<string, string>,
): ReadonlyMap<string, RuleHints> {
  const { sets } = collect(sources);
  const result = new Map<string, RuleHints>();
  for (const file of [...sets.keys()].toSorted(byText)) {
    const found = sets.get(file);
    if (found === undefined) continue;
    result.set(file, {
      providedDepsExports: [...found.provided].toSorted(byText),
      memoExports: [...found.memos].toSorted(byText),
    });
  }
  return result;
}

export function scanMemoReads(
  sources: ReadonlyMap<string, string>,
): ReadonlyMap<string, readonly string[]> {
  const { reads } = collect(sources);
  const result = new Map<string, readonly string[]>();
  for (const file of [...reads.keys()].toSorted(byText)) {
    result.set(file, [...(reads.get(file) ?? [])].toSorted(byText));
  }
  return result;
}

function collect(
  sources: ReadonlyMap<string, string>,
): Collected & { readonly modules: ReadonlyMap<string, ModuleInfo> } {
  const files = [...sources.keys()].toSorted(byText);
  const modules = new Map<string, ModuleInfo>();
  for (const file of files) {
    const text = sources.get(file);
    if (text !== undefined && isParsable(file, text)) {
      modules.set(file, readModule(file, text, sources));
    }
  }
  const collected: Collected = { sets: new Map(), reads: new Map() };
  for (const module of modules.values()) scanImporter(modules, module, collected);
  return { ...collected, modules };
}

const isLayerSink = (call: Node): call is CallExpression => {
  if (!isCallExpression(call) || !isPropertyAccessExpression(call.expression)) return false;
  const { expression: owner, name } = call.expression;
  if (!isIdentifier(owner)) return false;
  return owner.text === LAYER_NAMESPACE
    ? LAYER_MERGE_MEMBERS.has(name.text)
    : owner.text === RUNTIME_NAMESPACE && name.text === RUNTIME_MAKE;
};

function succeedHead(value: CallExpression): {
  readonly call: CallExpression;
  readonly expected: number;
} {
  const callee = value.expression;
  if (isCallExpression(callee) && value.arguments.length === 1)
    return { call: callee, expected: 1 };
  return { call: value, expected: 2 };
}

const isLayerSucceed = (member: Node): boolean =>
  isPropertyAccessExpression(member) &&
  isIdentifier(member.expression) &&
  member.expression.text === LAYER_NAMESPACE &&
  member.name.text === LAYER_SUCCEED;

function succeedService(node: Expression): string | undefined {
  const value = unwrap(node);
  if (!isCallExpression(value)) return undefined;
  const { call, expected } = succeedHead(value);
  const service = call.arguments[0];
  if (!isLayerSucceed(call.expression) || call.arguments.length !== expected) return undefined;
  return service !== undefined && isIdentifier(service) ? service.text : undefined;
}

function exportedSucceedService(module: ModuleInfo, name: string): string | undefined {
  const init = module.variables.get(name);
  if (init !== undefined) {
    const value = unwrap(init);
    if (!isArrowFunction(value)) return succeedService(value);
    return isBlock(value.body) ? returnedService(value.body) : succeedService(value.body);
  }
  for (const statement of module.source.statements) {
    if (isFunctionDeclaration(statement) && statement.name?.text === name && statement.body) {
      return returnedService(statement.body);
    }
  }
  return undefined;
}

function returnedService(body: Block): string | undefined {
  for (const statement of body.statements) {
    if (isReturnStatement(statement) && statement.expression !== undefined) {
      return succeedService(statement.expression);
    }
  }
  return undefined;
}

function plainDepsEntry(
  modules: ReadonlyMap<string, ModuleInfo>,
  sets: ReadonlyMap<string, HintSets>,
  importer: ModuleInfo,
  arg: Expression,
): string | undefined {
  const item = unwrap(arg);
  const named = isCallExpression(item) ? item.expression : item;
  if (!isIdentifier(named) || !importer.imports.has(named.text)) return undefined;
  const target = importedTarget(modules, importer, named);
  const defining = target === undefined ? undefined : modules.get(target.file);
  if (target === undefined || defining === undefined) return undefined;
  if (sets.get(target.file)?.provided.has(target.name) !== true) return undefined;
  const service = exportedSucceedService(defining, target.name);
  return service === undefined ? undefined : `${named.text}:${service}`;
}

export function scanPlainDepsImports(
  sources: ReadonlyMap<string, string>,
): ReadonlyMap<string, readonly string[]> {
  const { sets, modules } = collect(sources);
  const result = new Map<string, readonly string[]>();
  for (const importer of modules.values()) {
    const found = new Set<string>();
    const visit = (node: Node): void => {
      if (isLayerSink(node)) {
        for (const arg of node.arguments) {
          const entry = plainDepsEntry(modules, sets, importer, arg);
          if (entry !== undefined) found.add(entry);
        }
      }
      forEachChild(node, visit);
    };
    visit(importer.source);
    if (found.size > 0) result.set(importer.file, [...found].toSorted(byText));
  }
  return new Map([...result.entries()].toSorted(([a], [b]) => byText(a, b)));
}

export interface ServiceImportHints {
  readonly staticLayerImports: readonly string[];
  readonly serviceImports: readonly string[];
}

export function scanServiceImports(
  sources: ReadonlyMap<string, string>,
): ReadonlyMap<string, ServiceImportHints> {
  const { modules } = collect(sources);
  const result = new Map<string, ServiceImportHints>();
  for (const importer of modules.values()) {
    const services = new Map<string, readonly string[]>();
    for (const [local, binding] of importer.imports) {
      const target = definingTarget(modules, binding.from, binding.name);
      const statics =
        target === undefined ? undefined : modules.get(target.file)?.services.get(target.name);
      if (target !== undefined && statics !== undefined) services.set(local, statics);
    }
    if (services.size === 0) continue;
    const found = new Set<string>();
    const visit = (node: Node): void => {
      if (isPropertyAccessExpression(node) && isIdentifier(node.expression)) {
        const local = node.expression.text;
        const target = definingTargetOfImport(modules, importer, local);
        if (target !== undefined && services.get(local)?.includes(node.name.text) === true) {
          found.add(`${local}.${node.name.text}:${target.name}`);
        }
      }
      forEachChild(node, visit);
    };
    visit(importer.source);
    result.set(importer.file, {
      staticLayerImports: [...found].toSorted(byText),
      serviceImports: [...services.keys()].toSorted(byText),
    });
  }
  return new Map([...result.entries()].toSorted(([a], [b]) => byText(a, b)));
}

function definingTargetOfImport(
  modules: ReadonlyMap<string, ModuleInfo>,
  importer: ModuleInfo,
  local: string,
): Target | undefined {
  const binding = importer.imports.get(local);
  return binding === undefined ? undefined : definingTarget(modules, binding.from, binding.name);
}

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

function namesByImporter(
  sources: ReadonlyMap<string, string>,
  namesOf: (modules: ReadonlyMap<string, ModuleInfo>, importer: ModuleInfo) => readonly string[],
): ReadonlyMap<string, readonly string[]> {
  const { modules } = collect(sources);
  const result = new Map<string, readonly string[]>();
  for (const importer of modules.values()) {
    const names = namesOf(modules, importer);
    if (names.length > 0) result.set(importer.file, [...names].toSorted(byText));
  }
  return new Map([...result.entries()].toSorted(([a], [b]) => byText(a, b)));
}

export function scanFactoryMapImports(
  sources: ReadonlyMap<string, string>,
): ReadonlyMap<string, readonly string[]> {
  return namesByImporter(sources, (modules, importer) =>
    [...importer.imports.keys()].filter((local) => importsFactoryMap(modules, importer, local)),
  );
}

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
