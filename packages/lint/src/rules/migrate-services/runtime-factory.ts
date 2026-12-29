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

function consumerOf(reference: NodeRecord): FactoryConsumers {
  const callee = slotOf(reference);
  const call = parentOf(callee.node);
  if (callee.branched || call?.['type'] !== 'CallExpression' || call['callee'] !== callee.node) {
    return { ...NO_CONSUMERS, blocked: true };
  }
  const { node, branched } = slotOf(call);
  const id = heldId(node);
  const isWrapped = callee.node !== reference;
  return id === undefined
    ? { holders: [], findings: directMemberFindings(call), blocked: true }
    : { holders: [id], findings: [], blocked: isWrapped || branched || !isSoleDeclaration(id) };
}

export function factoryConsumers(sourceCode: SourceCode, slot: ValueSlot): FactoryConsumers {
  const fn = enclosingFunction(slot.node);
  if (fn === undefined) return NO_CONSUMERS;
  const factory = factoryOf(fn);
  if (factory === undefined) return NO_CONSUMERS;
  const consumers = referencesOf(sourceCode, factory.declaration, factory.id)
    .filter((reference) => !isExported(reference))
    .map(consumerOf);
  const isProved = !slot.branched && !factory.branched && alwaysReturns(fn, slot.node);
  return {
    holders: consumers.flatMap((consumer) => consumer.holders),
    findings: consumers.flatMap((consumer) => consumer.findings),
    blocked: consumers.some((consumer) => consumer.blocked || !isProved),
  };
}
