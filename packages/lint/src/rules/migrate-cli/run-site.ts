import type { Context } from '@oxlint/plugins';
import {
  asNode,
  identifierName,
  isRecord,
  nameOrValueOf,
  nodesOf,
  parentOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { descendantsInOrder } from '../../kit/ast.ts';
import { effectBindingsOf, resolveEffectMember } from '../../kit/effect-bindings.ts';
import { cliMemberOf, platformBindingsOf } from './bindings.ts';
import type { CliBindings } from './bindings.ts';
import { scopeOf, variableNamed } from '../../kit/imports.ts';

export interface RunSite {
  readonly statement: NodeRecord;
  readonly rootName: string;
  readonly versionText?: string;
  readonly depsText?: string;
  readonly reportNode?: NodeRecord;
}

export interface RunScan {
  readonly run?: RunSite;
  readonly fallback?: NodeRecord;
}

function textOf(context: Context, node: NodeRecord): string {
  return context.sourceCode.getText(asNode(node));
}

function propsOf(call: NodeRecord): readonly NodeRecord[] {
  return nodesOf(call['arguments']);
}

function propertyValue(record: NodeRecord, name: string): NodeRecord | undefined {
  if (record['type'] !== 'ObjectExpression') return undefined;
  for (const property of nodesOf(record['properties'])) {
    if (property['type'] !== 'Property' || property['computed'] === true) continue;
    if (nameOrValueOf(property['key']) === name && isRecord(property['value']))
      return property['value'];
  }
  return undefined;
}

function statementOf(node: NodeRecord): NodeRecord | undefined {
  let current: NodeRecord | undefined = node;
  while (current !== undefined && current['type'] !== 'Program') {
    if (current['type'] === 'ExpressionStatement') return current;
    current = parentOf(current);
  }
  return undefined;
}

function commandRunCall(context: Context, bindings: CliBindings, node: NodeRecord): boolean {
  if (node['type'] !== 'CallExpression' || !isRecord(node['callee'])) return false;
  const member = cliMemberOf(context, bindings, node['callee']);
  return member?.module === 'Command' && member.member === 'run';
}

function contains(outer: NodeRecord, inner: NodeRecord): boolean {
  let current: NodeRecord | undefined = inner;
  while (current !== undefined) {
    if (current === outer) return true;
    current = parentOf(current);
  }
  return false;
}

function dataLastRoot(runCall: NodeRecord): string | undefined {
  let current = parentOf(runCall);
  while (current !== undefined && current['type'] !== 'Program') {
    if (current['type'] === 'CallExpression' && isRecord(current['callee'])) {
      const callee = current['callee'];
      if (callee['type'] === 'MemberExpression' && nameOrValueOf(callee['property']) === 'pipe') {
        return isRecord(callee['object']) ? identifierName(callee['object']) : undefined;
      }
    }
    current = parentOf(current);
  }
  return undefined;
}

function isRunMainNode(node: NodeRecord, platform: ReadonlyMap<string, string>): boolean {
  const callee =
    node['type'] === 'CallExpression' && isRecord(node['callee']) ? node['callee'] : node;
  return isPlatformRunMain(callee, platform) || isRuntimeIdentifier(callee, platform);
}

function isPlatformRunMain(callee: NodeRecord, platform: ReadonlyMap<string, string>): boolean {
  if (callee['type'] !== 'MemberExpression' || nameOrValueOf(callee['property']) !== 'runMain')
    return false;
  const object = callee['object'];
  const local = isRecord(object) ? identifierName(object) : undefined;
  return local !== undefined && platform.get(local) === 'NodeRuntime';
}

function isRuntimeIdentifier(callee: NodeRecord, platform: ReadonlyMap<string, string>): boolean {
  if (callee['type'] !== 'Identifier' || typeof callee['name'] !== 'string') return false;
  return platform.get(callee['name']) === 'NodeRuntime';
}

function runMainFound(statement: NodeRecord, platform: ReadonlyMap<string, string>): boolean {
  return [statement, ...descendantsInOrder(statement)].some((node) =>
    isRunMainNode(node, platform),
  );
}

function providedLayers(
  context: Context,
  program: NodeRecord,
  statement: NodeRecord,
  runCall: NodeRecord,
): readonly NodeRecord[] {
  const bindings = effectBindingsOf(asNode(program));
  return [statement, ...descendantsInOrder(statement)]
    .filter((node) => isProvideCall(context, bindings, node))
    .map((node) => provideLayer(node, runCall))
    .filter((node): node is NodeRecord => node !== undefined);
}

function isProvideCall(
  context: Context,
  bindings: ReturnType<typeof effectBindingsOf>,
  node: NodeRecord,
): boolean {
  if (node['type'] !== 'CallExpression' || !isRecord(node['callee'])) return false;
  const callee = node['callee'];
  const use = resolveEffectMember(asNode(callee), bindings);
  if (use?.module === 'Effect' && use.member === 'provide') return true;
  return isUnboundEffectProvide(context, callee);
}

function isUnboundEffectProvide(context: Context, callee: NodeRecord): boolean {
  if (callee['type'] !== 'MemberExpression' || !isRecord(callee['object'])) return false;
  if (
    identifierName(callee['object']) !== 'Effect' ||
    nameOrValueOf(callee['property']) !== 'provide'
  )
    return false;
  return variableNamed(scopeOf(context, callee['object']), 'Effect') === undefined;
}

function provideLayer(node: NodeRecord, runCall: NodeRecord): NodeRecord | undefined {
  const args = propsOf(node);
  const piped = isPipeWithRun(node, runCall);
  if (!contains(node, runCall) && !piped) return undefined;
  return piped ? args[0] : args[1];
}

function isPipeWithRun(node: NodeRecord, runCall: NodeRecord): boolean {
  const parent = parentOf(node);
  if (!isRecord(parent) || parent['type'] !== 'CallExpression' || !isRecord(parent['callee']))
    return false;
  const callee = parent['callee'];
  return (
    callee['type'] === 'MemberExpression' &&
    nameOrValueOf(callee['property']) === 'pipe' &&
    contains(parent, runCall)
  );
}

function rootNameOf(runCall: NodeRecord, args: readonly NodeRecord[]): string | undefined {
  const first = args[0];
  if (!isRecord(first)) return undefined;
  return identifierName(first) ?? dataLastRoot(runCall);
}

export function runSiteOf(context: Context, program: NodeRecord, bindings: CliBindings): RunScan {
  const platform = platformBindingsOf(program);
  const runCalls = [program, ...descendantsInOrder(program)].filter((node) =>
    commandRunCall(context, bindings, node),
  );
  const first = runCalls[0];
  if (first === undefined) return {};
  const scan = scanRunCall(context, program, platform, first);
  if (scan.run === undefined) return scan;
  const next = runCalls[1];
  return next === undefined ? scan : { fallback: runCallee(next) };
}

function runCallee(runCall: NodeRecord): NodeRecord {
  return isRecord(runCall['callee']) ? runCall['callee'] : runCall;
}

function scanRunCall(
  context: Context,
  program: NodeRecord,
  platform: ReadonlyMap<string, string>,
  runCall: NodeRecord,
): RunScan {
  const args = propsOf(runCall);
  const rootName = rootNameOf(runCall, args);
  if (rootName === undefined) return { fallback: runCallee(runCall) };
  const statement = statementOf(runCall);
  if (statement === undefined) return { fallback: runCall };
  if (!runMainFound(statement, platform)) return { fallback: runCallee(runCall) };
  return makeRunSite(context, program, runCall, statement, rootName, args);
}

function makeRunSite(
  context: Context,
  program: NodeRecord,
  runCall: NodeRecord,
  statement: NodeRecord,
  rootName: string,
  args: readonly NodeRecord[],
): RunScan {
  const config = args.find((entry) => entry['type'] === 'ObjectExpression');
  const version = config === undefined ? undefined : propertyValue(config, 'version');
  const layers = providedLayers(context, program, statement, runCall);
  const nonPlatform = layers.filter((layer) => !isPlatformLayer(textOf(context, layer)));
  if (nonPlatform.length > 1) return { fallback: layerFallback(nonPlatform[0], runCall) };
  const dependency = nonPlatform[0];
  return {
    run: {
      statement,
      rootName,
      ...(version === undefined ? {} : { versionText: textOf(context, version) }),
      ...(dependency === undefined ? {} : { depsText: textOf(context, dependency) }),
    },
  };
}

function isPlatformLayer(path: string): boolean {
  return /^(?:\w+\.)?(?:NodeServices|NodeContext)\.layer$/.test(path);
}

function layerFallback(layer: NodeRecord | undefined, runCall: NodeRecord): NodeRecord {
  const provideCall = layer === undefined ? undefined : parentOf(layer);
  if (isRecord(provideCall) && isRecord(provideCall['callee'])) return provideCall['callee'];
  return runCallee(runCall);
}
