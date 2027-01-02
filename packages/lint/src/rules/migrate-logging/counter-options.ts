import { asNode, isRecord, keyTextOf, nodesOf, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { GateEnv } from '../migrate-concurrency/gate-bindings.ts';

export type CounterMethod = 'createCounter' | 'createUpDownCounter';

export type Tags = ReadonlyMap<string, NodeRecord>;

export interface Refusal {
  readonly reason: string;
}

export interface CounterOptions {
  readonly description: string | undefined;
  readonly tags: Tags;
}

export const COMPUTED_OPTIONS = 'its options are computed';
export const TWICE = 'an attribute is given twice, and its first value is not a constant';
export const COMMA = 'a comma expression is one of its operands';
const COMPUTED_TAGS = 'its attributes are computed';
const UNIT_TAG = 'its unit is an attribute, and OpenTelemetry takes the unit as an option';
const UNIT_KEYS: ReadonlySet<string> = new Set(['unit', 'time_unit']);

function isPlainValue(value: unknown): boolean {
  if (stringTextOf(value) !== undefined) return true;
  return isRecord(value) && (value['type'] === 'Literal' || value['type'] === 'Identifier');
}

export function losesCall(tags: Tags, key: string): boolean {
  const earlier = tags.get(key);
  return earlier !== undefined && !isPlainValue(earlier['value']);
}

export function putTag(tags: Map<string, NodeRecord>, key: string, property: NodeRecord): void {
  tags.delete(key);
  tags.set(key, property);
}

export function isComma(node: NodeRecord): boolean {
  return node['type'] === 'SequenceExpression';
}

function plainKeyOf(property: NodeRecord): string | undefined {
  const isPlain =
    property['type'] === 'Property' &&
    property['computed'] !== true &&
    property['kind'] === 'init' &&
    property['method'] !== true;
  return isPlain ? keyTextOf(property) : undefined;
}

export function tagsOf(node: unknown): Tags | Refusal {
  if (!isRecord(node) || node['type'] !== 'ObjectExpression') return { reason: COMPUTED_TAGS };
  const tags = new Map<string, NodeRecord>();
  for (const property of nodesOf(node['properties'])) {
    const key = plainKeyOf(property);
    if (key === undefined) return { reason: COMPUTED_TAGS };
    if (UNIT_KEYS.has(key)) return { reason: UNIT_TAG };
    if (losesCall(tags, key)) return { reason: TWICE };
    putTag(tags, key, property);
  }
  return tags;
}

function constantTagsOf(node: unknown): Tags | Refusal {
  const tags = tagsOf(node);
  if ('reason' in tags) return tags;
  const isConstant = [...tags.values()].every(
    (property) => stringTextOf(property['value']) !== undefined,
  );
  return isConstant ? tags : { reason: COMPUTED_TAGS };
}

function booleanOf(node: unknown): boolean | undefined {
  const value = isRecord(node) && node['type'] === 'Literal' ? node['value'] : undefined;
  return typeof value === 'boolean' ? value : undefined;
}

export function methodOf(call: NodeRecord): CounterMethod | undefined {
  const args = nodesOf(call['arguments']);
  const options = args[1];
  if (args.some((argument) => argument['type'] === 'SpreadElement')) return undefined;
  if (options === undefined) return 'createUpDownCounter';
  if (options['type'] !== 'ObjectExpression') return undefined;
  let isIncremental = false;
  for (const property of nodesOf(options['properties'])) {
    const key = plainKeyOf(property);
    if (key === undefined) return undefined;
    if (key !== 'incremental') continue;
    const flag = booleanOf(property['value']);
    if (flag === undefined) return undefined;
    isIncremental = flag;
  }
  return isIncremental ? 'createCounter' : 'createUpDownCounter';
}

function withOption(
  env: GateEnv,
  read: CounterOptions,
  property: NodeRecord,
): CounterOptions | Refusal {
  const value = property['value'];
  const key = plainKeyOf(property);
  if (key === 'description' && isRecord(value)) {
    if (read.description !== undefined) return { reason: COMPUTED_OPTIONS };
    if (isComma(value)) return { reason: COMMA };
    return { ...read, description: env.sourceCode.getText(asNode(value)) };
  }
  if (key === 'attributes') {
    const tags = constantTagsOf(value);
    return 'reason' in tags ? tags : { ...read, tags };
  }
  if (key === 'incremental') return read;
  const flag = booleanOf(value);
  if (key !== 'bigint') return { reason: COMPUTED_OPTIONS };
  return flag === false ? read : { reason: 'it counts with `bigint`' };
}

export function optionsOf(env: GateEnv, node: NodeRecord | undefined): CounterOptions | Refusal {
  let read: CounterOptions = { description: undefined, tags: new Map() };
  if (node === undefined) return read;
  if (node['type'] !== 'ObjectExpression') return { reason: COMPUTED_OPTIONS };
  for (const property of nodesOf(node['properties'])) {
    const next = withOption(env, read, property);
    if ('reason' in next) return next;
    read = next;
  }
  return read;
}
