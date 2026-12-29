import type { SourceCode } from '@oxlint/plugins';
import {
  asRecord,
  declaratorsOf,
  identifierName,
  isRecord,
  nodesOf,
  parentOf,
  rangeOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { declaredVariablesAt, scopeAt, visibleVariable } from '../../kit/node-guards.ts';
import { enclosingFunction } from './edits.ts';
import { returnedExpression } from './returns.ts';
import { directMemberFindings, slotOf } from './runtime-member.ts';
import type { RuntimeFinding, ValueSlot } from './runtime-member.ts';

interface FactoryConsumers {
  readonly holders: readonly NodeRecord[];
  readonly findings: readonly RuntimeFinding[];
  readonly blocked: boolean;
}

interface Factory {
  readonly declaration: NodeRecord;
  readonly id: NodeRecord;
  readonly branched: boolean;
}

interface HolderFields {
  readonly id: string;
  readonly value: string;
}

const HOLDER_FIELDS: ReadonlyMap<string, HolderFields> = new Map([
  ['VariableDeclarator', { id: 'id', value: 'init' }],
  ['AssignmentExpression', { id: 'left', value: 'right' }],
]);

const NO_CONSUMERS: FactoryConsumers = Object.freeze({
  holders: Object.freeze([]),
  findings: Object.freeze([]),
  blocked: false,
});

export function heldId(value: NodeRecord): NodeRecord | undefined {
  const holder = parentOf(value);
  const fields = HOLDER_FIELDS.get(String(holder?.['type']));
  if (holder === undefined || fields === undefined) return undefined;
  const id = holder[fields.value] === value ? holder[fields.id] : undefined;
  return isRecord(id) && identifierName(id) !== undefined ? id : undefined;
}

export function isSoleDeclaration(id: NodeRecord): boolean {
  const declarator = parentOf(id);
  return declarator !== undefined && declaratorsOf(parentOf(declarator)).length === 1;
}

export function referencesOf(
  sourceCode: SourceCode,
  declaration: NodeRecord,
  id: NodeRecord,
): readonly NodeRecord[] {
  const name = identifierName(id) ?? '';
  const declared = declaredVariablesAt(sourceCode, declaration).find(
    (candidate) => candidate.name === name,
  );
  const variable = declared ?? visibleVariable(scopeAt(sourceCode, id), name);
  return (variable?.references ?? [])
    .map((reference) => asRecord(reference.identifier))
    .filter((node) => node !== id)
    .toSorted((left, right) => rangeOf(left)[0] - rangeOf(right)[0]);
}

function factoryOf(fn: NodeRecord): Factory | undefined {
  if (fn['type'] === 'FunctionDeclaration') {
    const id = fn['id'];
    return isRecord(id) ? { declaration: fn, id, branched: false } : undefined;
  }
  const { node, branched } = slotOf(fn);
  const id = heldId(node);
  const declaration = parentOf(node);
  return id === undefined || declaration === undefined ? undefined : { declaration, id, branched };
}

function alwaysReturns(fn: NodeRecord, value: NodeRecord): boolean {
  if (returnedExpression(fn) !== value) return false;
  if (fn['body'] === value) return true;
  const body = fn['body'];
  const statements = isRecord(body) ? nodesOf(body['body']) : [];
  return statements.at(-1) === parentOf(value);
}

function isExported(reference: NodeRecord): boolean {
  const type = parentOf(reference)?.['type'];
  return type === 'ExportSpecifier' || type === 'ExportDefaultDeclaration';
}

export function isReturnedValue(node: NodeRecord): boolean {
  const parent = parentOf(node);
  return (
    parent?.['type'] === 'ReturnStatement' ||
    (parent?.['type'] === 'ArrowFunctionExpression' && parent['body'] === node)
  );
}

function forwardedConsumers(
  sourceCode: SourceCode,
  returned: NodeRecord,
  visited: Set<NodeRecord>,
): FactoryConsumers {
  const fn = isReturnedValue(returned) ? enclosingFunction(returned) : undefined;
  const factory = fn === undefined ? undefined : factoryOf(fn);
  if (factory === undefined || visited.has(factory.id)) return NO_CONSUMERS;
  visited.add(factory.id);
  return joined(consumersOf(sourceCode, factory, visited), true);
}

function joined(consumers: readonly FactoryConsumers[], blocked: boolean): FactoryConsumers {
  return {
    holders: consumers.flatMap((consumer) => consumer.holders),
    findings: consumers.flatMap((consumer) => consumer.findings),
    blocked,
  };
}

function consumerOf(
  sourceCode: SourceCode,
  reference: NodeRecord,
  visited: Set<NodeRecord>,
): FactoryConsumers {
  const callee = slotOf(reference);
  const call = parentOf(callee.node);
  if (callee.branched || call?.['type'] !== 'CallExpression' || call['callee'] !== callee.node) {
    return { ...NO_CONSUMERS, blocked: true };
  }
  const { node, branched } = slotOf(call);
  const id = heldId(node);
  const isWrapped = callee.node !== reference;
  if (id !== undefined) {
    return {
      holders: [id],
      findings: [],
      blocked: isWrapped || branched || !isSoleDeclaration(id),
    };
  }
  const forwarded = forwardedConsumers(sourceCode, node, visited);
  return {
    holders: forwarded.holders,
    findings: [...directMemberFindings(call), ...forwarded.findings],
    blocked: true,
  };
}

function consumersOf(
  sourceCode: SourceCode,
  factory: Factory,
  visited: Set<NodeRecord>,
): readonly FactoryConsumers[] {
  return referencesOf(sourceCode, factory.declaration, factory.id)
    .filter((reference) => !isExported(reference))
    .map((reference) => consumerOf(sourceCode, reference, visited));
}

export function factoryConsumers(sourceCode: SourceCode, slot: ValueSlot): FactoryConsumers {
  const fn = isReturnedValue(slot.node) ? enclosingFunction(slot.node) : undefined;
  if (fn === undefined) return NO_CONSUMERS;
  const factory = factoryOf(fn);
  if (factory === undefined) return NO_CONSUMERS;
  const consumers = consumersOf(sourceCode, factory, new Set([factory.id]));
  const isProved = !slot.branched && !factory.branched && alwaysReturns(fn, slot.node);
  return joined(
    consumers,
    consumers.some((consumer) => consumer.blocked || !isProved),
  );
}
