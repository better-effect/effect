import {
  forEachChild,
  isArrowFunction,
  isBlock,
  isCallExpression,
  isFunctionDeclaration,
  isIdentifier,
  isPropertyAccessExpression,
  isReturnStatement,
} from 'typescript';
import type { Block, CallExpression, Expression, Node } from 'typescript';
import type { RuleHints } from '@better-effect/lint';
import {
  byText,
  collect,
  definingTarget,
  definingTargetOfImport,
  importedTarget,
} from './importers-collect.ts';
import type { HintSets } from './importers-collect.ts';
import {
  LAYER_MERGE_MEMBERS,
  LAYER_NAMESPACE,
  LAYER_SUCCEED,
  RUNTIME_MAKE,
  RUNTIME_NAMESPACE,
  unwrap,
} from './importers-modules.ts';
import type { ModuleInfo } from './importers-modules.ts';

export { MAX_ALIAS_DEPTH } from './importers-modules.ts';
export { scanClockRuntimeFactories, scanFactoryMapImports } from './importers-runtime.ts';
export type { ClockRuntimeHints } from './importers-runtime.ts';
export { scanGenOpImports, scanOpImports } from './importers-ops.ts';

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
