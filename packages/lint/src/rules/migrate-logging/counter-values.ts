import { enclosing, isRecord, keyTextOf, nodesOf, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isFunctionNode } from '../../kit/core-ops.ts';
import { keyName } from '../../kit/failure-provenance.ts';
import { scopeAt, visibleVariable } from '../../kit/node-guards.ts';
import { returnedExpressions, someOutsideFunctions } from '../../kit/scan.ts';
import { unwrapGateValue } from '../migrate-concurrency/gate-bindings.ts';
import type { GateEnv } from '../migrate-concurrency/gate-bindings.ts';
import { sameNode } from '../migrate-concurrency/gate.ts';

type Path = readonly string[];
type Values = readonly NodeRecord[];
type Binding = NonNullable<ReturnType<typeof visibleVariable>>;

interface Walk {
  readonly env: GateEnv;
  readonly isMetric: (node: NodeRecord) => boolean;
  readonly seen: Map<object, Set<string>>;
}

interface Source {
  readonly node: NodeRecord;
  readonly path: Path;
}

type Reader = (walk: Walk, node: NodeRecord, path: Path) => Values;

interface Step {
  readonly key: string;
  readonly rest: Path;
}

type KeyReader = (walk: Walk, node: NodeRecord, step: Step) => Values;

const UNKNOWN: Values = Object.freeze([Object.freeze({ type: 'Unknown' })]);
const MAX_PATH = 16;
const MEMBERS: ReadonlySet<string> = new Set([
  'AccessorProperty',
  'MethodDefinition',
  'PropertyDefinition',
  'StaticBlock',
]);
const CLASSES: ReadonlySet<string> = new Set(['ClassDeclaration', 'ClassExpression']);
const READERS: ReadonlyMap<string, Reader> = new Map<string, Reader>([
  ['ArrayExpression', keyed(readArray)],
  ['AssignmentExpression', (walk, node, path) => valueOf(walk, node['right'], path)],
  ['CallExpression', readCall],
  ['ChainExpression', (walk, node, path) => valueOf(walk, node['expression'], path)],
  ['ClassDeclaration', (walk, node, path) => classValues(walk, { node, path }, true)],
  ['ClassExpression', (walk, node, path) => classValues(walk, { node, path }, true)],
  ['ConditionalExpression', readConditional],
  ['Identifier', readBinding],
  ['Literal', (_walk, node, path) => (node['value'] === null ? [] : plain(node, path))],
  ['LogicalExpression', readLogical],
  ['MemberExpression', readMember],
  ['NewExpression', readNew],
  ['ObjectExpression', keyed(readObject)],
  [
    'SequenceExpression',
    (walk, node, path) => valueOf(walk, nodesOf(node['expressions']).at(-1), path),
  ],
  ['ThisExpression', readThis],
]);

export function valuesMadeHere(
  env: GateEnv,
  node: NodeRecord,
  isMetric: (value: NodeRecord) => boolean,
): Values {
  return valuesAt({ env, isMetric, seen: new Map() }, node, []);
}

function valuesAt(walk: Walk, node: NodeRecord, path: Path): Values {
  if (path.length > MAX_PATH) return UNKNOWN;
  const value = unwrapGateValue(node);
  const read = READERS.get(String(value['type']));
  return read === undefined ? plain(value, path) : read(walk, value, path);
}

function valueOf(walk: Walk, node: unknown, path: Path): Values {
  return isRecord(node) ? valuesAt(walk, node, path) : UNKNOWN;
}

function plain(node: NodeRecord, path: Path): Values {
  return path.length === 0 ? [node] : UNKNOWN;
}

function isFirstVisit(walk: Walk, owner: object, key: string): boolean {
  const keys = walk.seen.get(owner) ?? new Set<string>();
  walk.seen.set(owner, keys);
  if (keys.has(key)) return false;
  keys.add(key);
  return true;
}

function readBinding(walk: Walk, node: NodeRecord, path: Path): Values {
  const name = String(node['name']);
  const variable = visibleVariable(scopeAt(walk.env.sourceCode, node), name);
  if (variable === undefined || variable.defs.length === 0) {
    return name === 'undefined' ? [] : UNKNOWN;
  }
  if (!isFirstVisit(walk, variable, path.join('.'))) return [];
  const [definition] = variable.defs;
  const type = String(definition?.type);
  if (type === 'Variable') return writtenValues(walk, variable, path);
  if (type !== 'ClassName' && type !== 'FunctionName') return UNKNOWN;
  return valueOf(walk, definition?.node, path);
}

function writtenValues(walk: Walk, variable: Binding, path: Path): Values {
  const names: readonly unknown[] = [
    ...variable.defs.map((definition) => definition.name),
    ...variable.references.map((reference) => reference.identifier),
  ];
  const sources = names.filter(isRecord).flatMap((name) => [
    ...sourcesOf(name, []).map((source) => ({
      node: source.node,
      path: [...source.path, ...path],
    })),
    ...storedInto(name, path),
  ]);
  if (sources.length === 0) return UNKNOWN;
  return sources.flatMap((source) => valuesAt(walk, source.node, source.path));
}

function sourcesOf(target: NodeRecord, path: Path): readonly Source[] {
  const parent = parentOf(target);
  switch (parent?.['type']) {
    case 'VariableDeclarator':
      return givenBy(parent['id'], target, { node: parent['init'], path });
    case 'AssignmentExpression':
      return givenBy(parent['left'], target, { node: parent['right'], path });
    case 'AssignmentPattern':
      return [
        ...sourcesOf(parent, path),
        ...givenBy(parent['left'], target, { node: parent['right'], path }),
      ];
    case 'Property':
      return propertySources(parent, target, path);
    case 'ArrayPattern':
      return elementSources(parent, target, path);
    case 'RestElement':
      return restSources(parent, path);
    default:
      return [];
  }
}

function givenBy(
  slot: unknown,
  target: NodeRecord,
  source: { readonly node: unknown; readonly path: Path },
): readonly Source[] {
  const { node, path } = source;
  return isRecord(slot) && sameNode(slot, target) && isRecord(node) ? [{ node, path }] : [];
}

function propertySources(property: NodeRecord, target: NodeRecord, path: Path): readonly Source[] {
  const pattern = parentOf(property);
  const key = keyTextOf(property);
  const value = property['value'];
  const isBound = pattern?.['type'] === 'ObjectPattern' && isRecord(value);
  if (!isBound || key === undefined || !sameNode(value, target)) return [];
  return sourcesOf(pattern, [key, ...path]);
}

function elementSources(pattern: NodeRecord, target: NodeRecord, path: Path): readonly Source[] {
  const elements = pattern['elements'];
  if (!Array.isArray(elements)) return [];
  const index = elements.findIndex((item) => isRecord(item) && sameNode(item, target));
  return index < 0 ? [] : sourcesOf(pattern, [String(index), ...path]);
}

function restSources(rest: NodeRecord, path: Path): readonly Source[] {
  const pattern = parentOf(rest);
  return pattern?.['type'] === 'ObjectPattern' ? sourcesOf(pattern, path) : [];
}

function storedInto(name: NodeRecord, path: Path): readonly Source[] {
  const [key, ...rest] = path;
  const member = parentOf(name);
  if (key === undefined || member?.['type'] !== 'MemberExpression') return [];
  const object = member['object'];
  if (!isRecord(object) || !sameNode(object, name) || memberKey(member) !== key) return [];
  return sourcesOf(member, []).map((source) => ({ node: source.node, path: rest }));
}

function memberKey(member: NodeRecord): string | undefined {
  const property = member['property'];
  if (isRecord(property) && property['type'] === 'PrivateIdentifier') {
    return `#${String(property['name'])}`;
  }
  const isIndex = member['computed'] === true && isRecord(property);
  return isIndex && typeof property['value'] === 'number'
    ? String(property['value'])
    : keyName(member);
}

function readMember(walk: Walk, node: NodeRecord, path: Path): Values {
  const key = memberKey(node);
  return key === undefined ? UNKNOWN : valueOf(walk, node['object'], [key, ...path]);
}

function readConditional(walk: Walk, node: NodeRecord, path: Path): Values {
  return [...valueOf(walk, node['consequent'], path), ...valueOf(walk, node['alternate'], path)];
}

function readLogical(walk: Walk, node: NodeRecord, path: Path): Values {
  const right = valueOf(walk, node['right'], path);
  return node['operator'] === '&&' ? right : [...valueOf(walk, node['left'], path), ...right];
}

function keyed(read: KeyReader): Reader {
  return (walk, node, path) => {
    const [key, ...rest] = path;
    return key === undefined ? [node] : read(walk, node, { key, rest });
  };
}

function readObject(walk: Walk, node: NodeRecord, { key, rest }: Step): Values {
  for (const item of nodesOf(node['properties']).toReversed()) {
    if (item['type'] === 'SpreadElement') {
      const spread = valueOf(walk, item['argument'], [key, ...rest]);
      if (spread.length > 0) return spread;
    } else if (keyTextOf(item) === key || numberKey(item) === key) {
      return heldValues(walk, item, rest);
    }
  }
  return [];
}

function numberKey(property: NodeRecord): string | undefined {
  const key = property['key'];
  const value = isRecord(key) ? key['value'] : undefined;
  return typeof value === 'number' ? String(value) : undefined;
}

function heldValues(walk: Walk, holder: NodeRecord, path: Path): Values {
  const value = holder['value'];
  if (holder['kind'] === 'get') return returnedValues(walk, value, path);
  return isRecord(value) ? valuesAt(walk, value, path) : [];
}

function readArray(walk: Walk, node: NodeRecord, { key, rest }: Step): Values {
  const elements: unknown = node['elements'];
  const index = Number(key);
  if (!Array.isArray(elements) || !Number.isInteger(index)) return UNKNOWN;
  const before: readonly unknown[] = elements.slice(0, index + 1);
  const isShifted = before.filter(isRecord).some((item) => item['type'] === 'SpreadElement');
  if (isShifted) return UNKNOWN;
  const element: unknown = elements[index];
  return isRecord(element) ? valuesAt(walk, element, rest) : [];
}

function readCall(walk: Walk, call: NodeRecord, path: Path): Values {
  if (walk.isMetric(call)) return plain(call, path);
  const passed = passedThrough(walk, call);
  if (passed !== undefined) return valueOf(walk, passed, path);
  const callee = call['callee'];
  return valueOf(walk, callee, []).flatMap((fn) => returnedValues(walk, fn, path));
}

function passedThrough(walk: Walk, call: NodeRecord): NodeRecord | undefined {
  const callee = call['callee'];
  if (!isRecord(callee)) return undefined;
  const [first] = nodesOf(call['arguments']);
  if (callee['name'] === 'pipe') return first;
  const object = callee['object'];
  const member = callee['type'] === 'MemberExpression' ? memberKey(callee) : undefined;
  if (member === 'pipe' && isRecord(object)) return object;
  return member === 'freeze' && isGlobalObject(walk, object) ? first : undefined;
}

function isGlobalObject(walk: Walk, node: unknown): boolean {
  if (!isRecord(node) || node['name'] !== 'Object') return false;
  const variable = visibleVariable(scopeAt(walk.env.sourceCode, node), 'Object');
  return variable === undefined || variable.defs.length === 0;
}

function returnedValues(walk: Walk, fn: unknown, path: Path): Values {
  if (!isRecord(fn) || !isFunctionNode(fn)) return UNKNOWN;
  if (fn['async'] === true || fn['generator'] === true) return UNKNOWN;
  return returnedExpressions(fn).flatMap((value) => valuesAt(walk, value, path));
}

function readNew(walk: Walk, node: NodeRecord, path: Path): Values {
  if (path.length === 0) return [node];
  return valueOf(walk, node['callee'], []).flatMap((owner) =>
    CLASSES.has(String(owner['type'])) ? classValues(walk, { node: owner, path }, false) : UNKNOWN,
  );
}

function readThis(walk: Walk, node: NodeRecord, path: Path): Values {
  if (path.length === 0) return [node];
  const member = enclosing(node, (ancestor) => MEMBERS.has(String(ancestor['type'])));
  const body = member === undefined ? undefined : parentOf(member);
  const owner = body === undefined ? undefined : parentOf(body);
  if (member === undefined || owner === undefined) return UNKNOWN;
  const isStatic = member['static'] === true || member['type'] === 'StaticBlock';
  return classValues(walk, { node: owner, path }, isStatic);
}

function classValues(walk: Walk, source: Source, isStatic: boolean): Values {
  const [key, ...rest] = source.path;
  if (key === undefined) return [source.node];
  const side = isStatic ? 'static' : 'instance';
  if (!isFirstVisit(walk, source.node, `${side}.${source.path.join('.')}`)) return [];
  const body = source.node['body'];
  const members = isRecord(body) ? nodesOf(body['body']) : [];
  const ofSide = members.filter((item) => (item['static'] === true) === isStatic);
  const declared = ofSide.filter((item) => classKey(item) === key);
  const assigned = ofSide.flatMap((item) => assignedThis(item, key));
  if (declared.length === 0 && assigned.length === 0) return UNKNOWN;
  return [
    ...declared.flatMap((item) => heldValues(walk, item, rest)),
    ...assigned.flatMap((value) => valuesAt(walk, value, rest)),
  ];
}

function classKey(member: NodeRecord): string | undefined {
  const key = member['key'];
  if (isRecord(key) && key['type'] === 'PrivateIdentifier') return `#${String(key['name'])}`;
  return keyTextOf(member);
}

function assignedThis(member: NodeRecord, key: string): Values {
  const method = member['value'];
  const body = isRecord(method) ? method['body'] : undefined;
  if (member['type'] !== 'MethodDefinition' || !isRecord(body)) return [];
  const found: NodeRecord[] = [];
  someOutsideFunctions(body, (node) => {
    const left = node['left'];
    const right = node['right'];
    if (node['type'] !== 'AssignmentExpression' || !isRecord(left)) return false;
    const object = left['object'];
    const isOwn = isRecord(object) && object['type'] === 'ThisExpression';
    if (isOwn && memberKey(left) === key && isRecord(right)) found.push(right);
    return false;
  });
  return found;
}
