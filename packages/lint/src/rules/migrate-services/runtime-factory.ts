import type { SourceCode } from '@oxlint/plugins';
import {
  asRecord,
  declaratorsOf,
  identifierName,
  isRecord,
  parentOf,
  rangeOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { declaredVariablesAt, scopeAt, visibleVariable } from '../../kit/node-guards.ts';
import { descendantsOf, enclosingFunction } from './edits.ts';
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

function isReturned(fn: NodeRecord, value: NodeRecord): boolean {
  return fn['body'] === value || parentOf(value)?.['type'] === 'ReturnStatement';
}

function isOnlyReturn(fn: NodeRecord, value: NodeRecord): boolean {
  const body = fn['body'];
  if (body === value) return true;
  if (!isRecord(body)) return false;
  const returns = descendantsOf(body).filter(
    (node) => node['type'] === 'ReturnStatement' && enclosingFunction(node) === fn,
  );
  return returns.length === 1;
}

function isExported(reference: NodeRecord): boolean {
  const type = parentOf(reference)?.['type'];
  return type === 'ExportSpecifier' || type === 'ExportDefaultDeclaration';
}

function consumerOf(reference: NodeRecord): FactoryConsumers {
  const call = parentOf(reference);
  if (call?.['type'] !== 'CallExpression' || call['callee'] !== reference) {
    return { ...NO_CONSUMERS, blocked: true };
  }
  const { node, branched } = slotOf(call);
  const id = heldId(node);
  return id === undefined
    ? { holders: [], findings: directMemberFindings(call), blocked: true }
    : { holders: [id], findings: [], blocked: branched || !isSoleDeclaration(id) };
}

export function factoryConsumers(sourceCode: SourceCode, slot: ValueSlot): FactoryConsumers {
  const fn = enclosingFunction(slot.node);
  if (fn === undefined || !isReturned(fn, slot.node)) return NO_CONSUMERS;
  const factory = factoryOf(fn);
  if (factory === undefined) return NO_CONSUMERS;
  const consumers = referencesOf(sourceCode, factory.declaration, factory.id)
    .filter((reference) => !isExported(reference))
    .map(consumerOf);
  const isProved = !slot.branched && !factory.branched && isOnlyReturn(fn, slot.node);
  return {
    holders: consumers.flatMap((consumer) => consumer.holders),
    findings: consumers.flatMap((consumer) => consumer.findings),
    blocked: consumers.some((consumer) => consumer.blocked || !isProved),
  };
}
