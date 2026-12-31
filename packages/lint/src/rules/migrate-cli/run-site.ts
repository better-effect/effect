import type { Context } from '@oxlint/plugins';
import {
  asNode,
  descendantsInOrder,
  identifierName,
  isRecord,
  nameOrValueOf,
  nodesOf,
  parentOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { effectBindingsOf, resolveEffectMember } from '../../kit/effect-bindings.ts';
import { resolvesToImport, scopeOf } from '../../kit/imports.ts';
import { isCommandCall, platformBindingsOf, platformNameOf } from './bindings.ts';
import type { CliBindings, PlatformBindings } from './bindings.ts';
import { operandOf, pipeTarget } from './command-chain.ts';
import { isLostWhenMoved } from './references.ts';

export interface RunSite {
  readonly statement: NodeRecord;
  readonly rootName: string;
  readonly rootReference: NodeRecord;
  readonly versionText?: string;
  readonly versionNode?: NodeRecord;
  readonly depsText?: string;
  readonly depsNode?: NodeRecord;
}

export interface RunScan {
  readonly run?: RunSite;
  readonly fallbacks: readonly NodeRecord[];
  readonly statements: readonly NodeRecord[];
  readonly roots: readonly NodeRecord[];
  readonly retained: readonly NodeRecord[];
}

interface Reader {
  readonly context: Context;
  readonly bindings: CliBindings;
  readonly platform: PlatformBindings;
  readonly effect: ReturnType<typeof effectBindingsOf>;
  readonly runCall: NodeRecord;
}

interface Draft {
  root?: NodeRecord;
  options?: NodeRecord;
  failure?: NodeRecord;
  readonly layers: NodeRecord[];
}

const BLOCKS: ReadonlySet<string> = new Set(['BlockStatement', 'IfStatement']);
const PLATFORM_LAYERS: ReadonlySet<string> = new Set(['NodeServices', 'NodeContext']);
const UNCERTAIN: ReadonlySet<string> = new Set([
  'ChainExpression',
  'TSAsExpression',
  'TSSatisfiesExpression',
  'TSNonNullExpression',
]);

function calleeOf(call: NodeRecord): NodeRecord {
  return isRecord(call['callee']) ? call['callee'] : call;
}

function argsOf(call: NodeRecord): readonly NodeRecord[] {
  return nodesOf(call['arguments']);
}

function fail(draft: Draft, node: NodeRecord): void {
  draft.failure ??= node;
}

function isRunner(reader: Reader, node: NodeRecord | undefined): boolean {
  if (node?.['type'] !== 'MemberExpression' || node['computed'] === true) return false;
  const object = node['object'];
  return (
    nameOrValueOf(node['property']) === 'runMain' &&
    isRecord(object) &&
    platformNameOf(reader.context, reader.platform, object) === 'NodeRuntime'
  );
}

function isProvide(reader: Reader, call: NodeRecord): boolean {
  if (call['type'] !== 'CallExpression' || !isRecord(call['callee'])) return false;
  const callee = call['callee'];
  const use = resolveEffectMember(asNode(callee), reader.effect);
  if (use?.module !== 'Effect' || use.member !== 'provide') return false;
  const root = callee['type'] === 'MemberExpression' ? callee['object'] : callee;
  const name = identifierName(root);
  return isRecord(root) && name !== undefined
    ? resolvesToImport(scopeOf(reader.context, root), name)
    : false;
}

function isUnboundProvide(callee: NodeRecord): boolean {
  return (
    callee['type'] === 'MemberExpression' &&
    identifierName(callee['object']) === 'Effect' &&
    nameOrValueOf(callee['property']) === 'provide'
  );
}

function unknownStep(reader: Reader, draft: Draft, step: NodeRecord): void {
  const operand = operandOf(reader.context, reader.bindings, step);
  if (operand.uncertain !== undefined) {
    fail(draft, operand.uncertain);
    return;
  }
  const callee = operand.node['callee'];
  fail(draft, isRecord(callee) && isUnboundProvide(callee) ? callee : operand.node);
}

function readStep(reader: Reader, draft: Draft, step: NodeRecord): void {
  const [layer, extra] = argsOf(step);
  if (isProvide(reader, step) && layer !== undefined && extra === undefined) {
    draft.layers.push(layer);
  } else {
    unknownStep(reader, draft, step);
  }
}

function readDataFirst(reader: Reader, draft: Draft): void {
  const args = argsOf(reader.runCall);
  const [root, options, extra] = args;
  if (root === undefined || options === undefined) {
    fail(draft, calleeOf(reader.runCall));
    return;
  }
  if (extra !== undefined) fail(draft, extra);
  if (root['type'] !== 'Identifier') fail(draft, root);
  draft.root = root;
  draft.options = options;
}

function readDataLast(reader: Reader, draft: Draft, root: NodeRecord): void {
  const [options, extra] = argsOf(reader.runCall);
  draft.root = root;
  if (options === undefined) fail(draft, calleeOf(reader.runCall));
  else draft.options = options;
  if (extra !== undefined) fail(draft, extra);
}

function readPipe(
  reader: Reader,
  draft: Draft,
  target: NodeRecord,
  steps: readonly NodeRecord[],
): void {
  const dataLast = steps[0] === reader.runCall && target['type'] === 'Identifier';
  if (dataLast) readDataLast(reader, draft, target);
  else readValue(reader, draft, target);
  for (const step of dataLast ? steps.slice(1) : steps) readStep(reader, draft, step);
}

function readValue(reader: Reader, draft: Draft, node: NodeRecord): void {
  const operand = operandOf(reader.context, reader.bindings, node);
  if (operand.uncertain !== undefined) {
    fail(draft, operand.uncertain);
    return;
  }
  const value = operand.node;
  if (value === reader.runCall) {
    readDataFirst(reader, draft);
    return;
  }
  const target = pipeTarget(value);
  if (target !== undefined) {
    readPipe(reader, draft, target, argsOf(value));
    return;
  }
  const [inner, layer, extra] = argsOf(value);
  if (isProvide(reader, value) && inner !== undefined && layer !== undefined && !extra) {
    readValue(reader, draft, inner);
    draft.layers.push(layer);
  } else {
    unknownStep(reader, draft, value);
  }
}

function readRunnerCall(reader: Reader, draft: Draft, call: NodeRecord): void {
  const [value, extra] = argsOf(call);
  if (extra !== undefined) fail(draft, extra);
  if (value === undefined) fail(draft, calleeOf(call));
  else readValue(reader, draft, value);
}

function readRunnerPipe(reader: Reader, draft: Draft, expression: NodeRecord): void {
  const target = pipeTarget(expression);
  const steps = argsOf(expression);
  if (target === undefined || !isRunner(reader, steps.at(-1))) {
    fail(draft, calleeOf(reader.runCall));
    return;
  }
  readPipe(reader, draft, target, steps.slice(0, -1));
}

function readStatement(reader: Reader, draft: Draft, statement: NodeRecord): void {
  const expression = statement['expression'];
  if (!isRecord(expression)) return;
  const operand = operandOf(reader.context, reader.bindings, expression);
  if (operand.uncertain !== undefined) {
    fail(draft, operand.uncertain);
    return;
  }
  const { node } = operand;
  const isRunnerCall =
    node['type'] === 'CallExpression' &&
    isRecord(node['callee']) &&
    isRunner(reader, node['callee']);
  if (isRunnerCall) readRunnerCall(reader, draft, node);
  else readRunnerPipe(reader, draft, node);
}

function statementOf(node: NodeRecord): NodeRecord | undefined {
  let current: NodeRecord | undefined = node;
  while (current !== undefined && current['type'] !== 'ExpressionStatement') {
    current = parentOf(current);
  }
  return current;
}

function isFileLevel(statement: NodeRecord): boolean {
  let current = parentOf(statement);
  while (current !== undefined && BLOCKS.has(String(current['type']))) current = parentOf(current);
  return current?.['type'] === 'Program';
}

function optionProperty(draft: Draft, property: NodeRecord): NodeRecord | undefined {
  const value = property['value'];
  const isVersion =
    property['type'] === 'Property' &&
    property['computed'] !== true &&
    nameOrValueOf(property['key']) === 'version';
  const isOtherLiteral =
    isRecord(value) && value['type'] === 'Literal' && typeof value['value'] !== 'string';
  if (isVersion && isRecord(value) && !isOtherLiteral) return value;
  fail(draft, property);
  return undefined;
}

function versionOf(draft: Draft): NodeRecord | undefined {
  const options = draft.options;
  if (options === undefined) return undefined;
  if (options['type'] !== 'ObjectExpression') {
    fail(draft, options);
    return undefined;
  }
  const [first, second] = nodesOf(options['properties']);
  if (first === undefined) {
    fail(draft, options);
    return undefined;
  }
  const version = optionProperty(draft, first);
  if (second !== undefined) fail(draft, second);
  return version;
}

function checkVersion(reader: Reader, draft: Draft, version: NodeRecord): void {
  const nodes = [version, ...descendantsInOrder(version)];
  const unsafe =
    UNCERTAIN.has(String(version['type'])) ||
    nodes.some((node) => node['type'] === 'AwaitExpression') ||
    nodes.some((node) => isLostWhenMoved(reader.context, node, version));
  if (unsafe) fail(draft, version);
}

function isPlatformLayerName(reader: Reader, node: NodeRecord): boolean {
  return PLATFORM_LAYERS.has(platformNameOf(reader.context, reader.platform, node) ?? '');
}

function isPlatformLayer(reader: Reader, node: NodeRecord): boolean {
  const object = node['object'];
  return (
    node['type'] === 'MemberExpression' &&
    node['computed'] !== true &&
    nameOrValueOf(node['property']) === 'layer' &&
    isRecord(object) &&
    isPlatformLayerName(reader, object)
  );
}

function appLayer(reader: Reader, draft: Draft): NodeRecord | undefined {
  const own = draft.layers.filter((layer) => !isPlatformLayer(reader, layer));
  const refused = own.find(
    (layer) =>
      UNCERTAIN.has(String(layer['type'])) ||
      layer['type'] === 'SpreadElement' ||
      descendantsInOrder(layer).some((node) => isPlatformLayerName(reader, node)),
  );
  if (refused !== undefined) fail(draft, refused);
  const [first, second] = own;
  const provide = second === undefined ? undefined : parentOf(second);
  if (provide !== undefined) fail(draft, calleeOf(provide));
  return first;
}

function sourceOf(reader: Reader, node: NodeRecord): string {
  const text = reader.context.sourceCode.getText(asNode(node));
  return node['type'] === 'SequenceExpression' ? `(${text})` : text;
}

function siteOf(
  reader: Reader,
  draft: Draft,
  statement: NodeRecord,
): Pick<RunScan, 'run' | 'retained'> {
  const version = versionOf(draft);
  if (version !== undefined) checkVersion(reader, draft, version);
  const layer = appLayer(reader, draft);
  const retained = [version, layer].filter((node): node is NodeRecord => node !== undefined);
  const root = draft.root;
  const rootName = identifierName(root);
  if (draft.failure !== undefined || root === undefined || rootName === undefined) {
    return { retained };
  }
  return {
    retained,
    run: {
      statement,
      rootName,
      rootReference: root,
      ...(version === undefined
        ? {}
        : { versionNode: version, versionText: sourceOf(reader, version) }),
      ...(layer === undefined ? {} : { depsNode: layer, depsText: sourceOf(reader, layer) }),
    },
  };
}

function rootsOf(runCall: NodeRecord): readonly NodeRecord[] {
  const parent = parentOf(runCall);
  const target = parent === undefined ? undefined : pipeTarget(parent);
  return [argsOf(runCall)[0], target].filter(
    (node): node is NodeRecord => node?.['type'] === 'Identifier',
  );
}

function scanFirst(
  reader: Reader,
  statement: NodeRecord | undefined,
): Pick<RunScan, 'run' | 'retained'> & { readonly failure?: NodeRecord } {
  if (statement === undefined || !isFileLevel(statement)) {
    return { retained: [], failure: calleeOf(reader.runCall) };
  }
  const draft: Draft = { layers: [] };
  readStatement(reader, draft, statement);
  const site = siteOf(reader, draft, statement);
  return draft.failure === undefined ? site : { ...site, failure: draft.failure };
}

export function runSiteOf(context: Context, program: NodeRecord, bindings: CliBindings): RunScan {
  const runCalls = descendantsInOrder(program).filter((node) =>
    isCommandCall(context, bindings, node, 'run'),
  );
  const [first, second] = runCalls;
  if (first === undefined) return { fallbacks: [], statements: [], roots: [], retained: [] };
  const reader: Reader = {
    context,
    bindings,
    platform: platformBindingsOf(program),
    effect: effectBindingsOf(asNode(program)),
    runCall: first,
  };
  const scanned = scanFirst(reader, statementOf(first));
  const fallbacks = [scanned.failure, second === undefined ? undefined : calleeOf(second)];
  return {
    ...(scanned.run === undefined ? {} : { run: scanned.run }),
    retained: scanned.retained,
    fallbacks: fallbacks.filter((node): node is NodeRecord => node !== undefined),
    statements: runCalls.map(statementOf).filter((node): node is NodeRecord => node !== undefined),
    roots: runCalls.flatMap(rootsOf),
  };
}
