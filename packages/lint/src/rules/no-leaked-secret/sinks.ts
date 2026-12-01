import type { Node } from '@oxlint/plugins';
import { childNodes, isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { beCallee } from '../../kit/better-effect-imports.ts';
import { isNamedErrorCall } from '../../kit/failure-tag.ts';
import type { BeName } from '../../kit/better-effect-imports.ts';
import { propertyKeyName } from '../../kit/options.ts';

/** Logger method names that are always sinks. */
export const LOGGER_METHODS: readonly string[] = ['log', 'info', 'warn', 'error', 'debug'];

/** Per-file facts the sink walk needs. */
export interface SinkContext {
  readonly names: ReadonlyMap<string, BeName>;
  readonly namespaces: ReadonlyMap<string, string>;
  readonly taggedClassNames: ReadonlySet<string>;
  readonly loggerMethods: ReadonlySet<string>;
}

const FUNCTION_TYPES: ReadonlySet<string> = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
]);

function memberName(node: unknown): string | undefined {
  if (!isRecord(node) || node['type'] !== 'MemberExpression' || node['computed'] === true) {
    return undefined;
  }
  const property = node['property'];
  return isRecord(property) && property['type'] === 'Identifier'
    ? String(property['name'])
    : undefined;
}

function isLoggerObject(object: unknown): boolean {
  if (!isRecord(object)) return false;
  if (object['type'] === 'Identifier')
    return object['name'] === 'log' || object['name'] === 'logger';
  const name = memberName(object);
  return name === 'log' || name === 'logger';
}

function isSinkCall(call: NodeRecord, context: SinkContext): boolean {
  const callee = call['callee'];
  if (!isRecord(callee)) return false;
  if (callee['type'] === 'Identifier') return callee['name'] === 'fail';
  const method = memberName(callee);
  if (method === undefined) return false;
  const object = callee['object'];
  if (isRecord(object) && object['type'] === 'Identifier') {
    if (object['name'] === 'JSON') return method === 'stringify';
    if (object['name'] === 'console') return true;
    if (method === 'fail') return true;
  }
  return context.loggerMethods.has(method) && isLoggerObject(object);
}

/** True when the chain (`trail[0]` is the revealed call) passes through the `attributes` object of a `traced` call. */
function inTracedAttributes(
  call: NodeRecord,
  trail: readonly NodeRecord[],
  context: SinkContext,
): boolean {
  const callee = beCallee(call['callee'], context.names, context.namespaces);
  if (callee?.pkg !== 'otel' || callee.name !== 'traced') return false;
  const object = trail[trail.length - 1];
  const property = trail[trail.length - 2];
  if (object?.['type'] !== 'ObjectExpression' || property === undefined) return false;
  return propertyKeyName(property) === 'attributes';
}

function isTaggedConstruction(current: NodeRecord, context: SinkContext): boolean {
  const callee = current['callee'];
  return (
    isRecord(callee) &&
    callee['type'] === 'Identifier' &&
    context.taggedClassNames.has(String(callee['name']))
  );
}

/** True when this ancestor step makes the revealed value reach a sink. */
function stepIsSink(
  current: NodeRecord,
  trail: readonly NodeRecord[],
  context: SinkContext,
): boolean {
  const type = String(current['type']);
  const child = trail[trail.length - 1];
  if (type === 'TemplateLiteral') {
    const outer = parentOf(current);
    return outer?.['type'] !== 'TaggedTemplateExpression' || outer['quasi'] !== current;
  }
  if (type === 'CallExpression' && current['callee'] !== child) {
    return isSinkCall(current, context) || inTracedAttributes(current, trail, context);
  }
  if (type === 'NewExpression' && current['callee'] !== child) {
    return isTaggedConstruction(current, context);
  }
  return false;
}

function endsSearch(type: string): boolean {
  return FUNCTION_TYPES.has(type) || type.endsWith('Statement') || type.endsWith('Declaration');
}

/** True when `node` (a recognised `reveal` call) sits in a sink on the path up to the first function or statement. */
export function isInSink(node: NodeRecord, context: SinkContext): boolean {
  const trail: NodeRecord[] = [node];
  let current = parentOf(node);
  while (current !== undefined) {
    if (endsSearch(String(current['type']))) return false;
    if (stepIsSink(current, trail, context)) return true;
    trail.push(current);
    current = parentOf(current);
  }
  return false;
}

function extendsTagged(
  cls: NodeRecord,
  context: Pick<SinkContext, 'names' | 'namespaces'>,
): boolean {
  let current: unknown = cls['superClass'];
  while (isRecord(current) && current['type'] === 'CallExpression') {
    if (isNamedErrorCall(current, context.names, context.namespaces)) return true;
    current = current['callee'];
  }
  return false;
}

/** Names of the classes of the file that extend core `NamedError(...)` (in either call shape). */
export function taggedClassNames(
  program: Node,
  names: ReadonlyMap<string, BeName>,
  namespaces: ReadonlyMap<string, string>,
): ReadonlySet<string> {
  const found = new Set<string>();
  const visit = (node: NodeRecord): void => {
    if (node['type'] === 'ClassDeclaration' && extendsTagged(node, { names, namespaces })) {
      const id = node['id'];
      if (isRecord(id) && typeof id['name'] === 'string') found.add(id['name']);
    }
    for (const child of childNodes(node)) visit(child);
  };
  visit(program as unknown as NodeRecord);
  return found;
}
