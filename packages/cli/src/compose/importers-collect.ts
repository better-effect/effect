import {
  forEachChild,
  isCallExpression,
  isIdentifier,
  isObjectLiteralExpression,
  isPropertyAccessExpression,
  isSpreadAssignment,
  isYieldExpression,
} from 'typescript';
import type { CallExpression, Expression, Node } from 'typescript';
import {
  MAX_ALIAS_DEPTH,
  PROVIDE_CALLEE,
  RUN_CALLEE,
  USE_CALLEE,
  isParsable,
  readModule,
  unwrap,
} from './importers-modules.ts';
import type { ModuleInfo, Target } from './importers-modules.ts';

export function definingTarget(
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

export function importedTarget(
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

export interface HintSets {
  provided: Set<string>;
  memos: Set<string>;
}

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

export const byText = (a: string, b: string): number => {
  if (a < b) return -1;
  return a > b ? 1 : 0;
};

export function collect(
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

export function definingTargetOfImport(
  modules: ReadonlyMap<string, ModuleInfo>,
  importer: ModuleInfo,
  local: string,
): Target | undefined {
  const binding = importer.imports.get(local);
  return binding === undefined ? undefined : definingTarget(modules, binding.from, binding.name);
}

export function namesByImporter(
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
