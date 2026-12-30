import type { Context, SourceCode } from '@oxlint/plugins';
import { asNode, identifierName, nodesOf, stringTextOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { visibleBeCallee } from '../../kit/better-effect-imports.ts';
import type { BeName } from '../../kit/better-effect-imports.ts';
import { isFunctionNode } from '../../kit/core-ops.ts';
import { keyName } from '../../kit/failure-provenance.ts';
import { isTagRead } from '../../kit/failure-tag.ts';
import { localBindingOf, unwrapped } from '../../kit/local-binding.ts';
import { childOf } from '../../kit/node-guards.ts';

export const PREDICATE_LABEL_MAX = 80;

const EQUAL: ReadonlySet<unknown> = new Set(['===', '==']);
const COMPARED: ReadonlySet<unknown> = new Set(['===', '==', '!==', '!=']);

interface PredicateFile {
  readonly context: Context;
  readonly sourceCode: SourceCode;
  readonly beNames: ReadonlyMap<string, BeName>;
  readonly beNamespaces: ReadonlyMap<string, string>;
}

interface Decision {
  readonly param: string;
  readonly result: NodeRecord;
}

interface NamedTag {
  readonly name: string;
  readonly literal: NodeRecord;
}

function resultOf(fn: NodeRecord): NodeRecord | undefined {
  const body = childOf(fn, 'body');
  if (body?.['type'] !== 'BlockStatement') return body;
  const [only, ...rest] = nodesOf(body['body']);
  if (only?.['type'] !== 'ReturnStatement' || rest.length > 0) return undefined;
  return childOf(only, 'argument');
}

function decisionOf(fn: NodeRecord | undefined): Decision | undefined {
  if (fn === undefined || !isFunctionNode(fn)) return undefined;
  if (fn['async'] === true || fn['generator'] === true) return undefined;
  const params = nodesOf(fn['params']);
  const result = resultOf(fn);
  if (result === undefined || params.length > 1) return undefined;
  return { param: identifierName(params[0]) ?? '', result };
}

function isParam(node: unknown, param: string): boolean {
  return identifierName(unwrapped(node)) === param;
}

function readsTag(side: NodeRecord | undefined, param: string): boolean {
  return side !== undefined && isTagRead(side) && isParam(side['object'], param);
}

function tagIn(
  test: NodeRecord,
  operators: ReadonlySet<unknown>,
  param: string,
): NamedTag | undefined {
  if (test['type'] !== 'BinaryExpression' || !operators.has(test['operator'])) return undefined;
  const left = unwrapped(test['left']);
  const right = unwrapped(test['right']);
  const literal = readsTag(left, param) ? right : left;
  const name = stringTextOf(literal);
  if (literal === undefined || name === undefined) return undefined;
  return readsTag(left, param) || readsTag(right, param) ? { name, literal } : undefined;
}

function namedTags(node: unknown, param: string): readonly NamedTag[] {
  const test = unwrapped(node);
  if (test === undefined) return [];
  if (test['type'] !== 'LogicalExpression' || test['operator'] !== '||') {
    const tag = tagIn(test, EQUAL, param);
    return tag === undefined ? [] : [tag];
  }
  const left = namedTags(test['left'], param);
  const right = namedTags(test['right'], param);
  return left.length > 0 && right.length > 0 ? [...left, ...right] : [];
}

function isFlagRead(node: unknown, param: string): boolean {
  const member = unwrapped(node);
  return (
    member?.['type'] === 'MemberExpression' &&
    isParam(member['object'], param) &&
    keyName(member) === 'transient'
  );
}

function isBooleanLiteral(node: unknown): boolean {
  const literal = unwrapped(node);
  return literal?.['type'] === 'Literal' && typeof literal['value'] === 'boolean';
}

function isClassName(node: unknown): boolean {
  const name = unwrapped(node);
  if (name?.['type'] !== 'MemberExpression') return identifierName(name) !== undefined;
  return keyName(name) !== undefined && isClassName(name['object']);
}

function comparesFlag(flag: unknown, value: unknown, param: string): boolean {
  return isFlagRead(flag, param) && isBooleanLiteral(value);
}

function isComparison(test: NodeRecord, param: string): boolean {
  const { left, right } = test;
  if (test['operator'] === 'instanceof') return isParam(left, param) && isClassName(right);
  if (tagIn(test, COMPARED, param) !== undefined) return true;
  if (!COMPARED.has(test['operator'])) return false;
  return comparesFlag(left, right, param) || comparesFlag(right, left, param);
}

function isCoreTransient(file: PredicateFile, node: unknown): boolean {
  const target = unwrapped(node);
  const named = visibleBeCallee(file.context, target, file.beNames, file.beNamespaces);
  return named?.pkg === 'core' && named.name === 'isTransient';
}

function isTransientCall(file: PredicateFile, call: NodeRecord, param: string): boolean {
  const args = nodesOf(call['arguments']);
  return args.length === 1 && isParam(args[0], param) && isCoreTransient(file, call['callee']);
}

function isClassTest(file: PredicateFile, node: unknown, param: string): boolean {
  const test = unwrapped(node);
  if (test === undefined) return false;
  switch (test['type']) {
    case 'LogicalExpression':
      return isClassTest(file, test['left'], param) && isClassTest(file, test['right'], param);
    case 'UnaryExpression':
      return test['operator'] === '!' && isClassTest(file, test['argument'], param);
    case 'BinaryExpression':
      return isComparison(test, param);
    case 'CallExpression':
      return isTransientCall(file, test, param);
    default:
      return isFlagRead(test, param) || isBooleanLiteral(test);
  }
}

function retryNames(
  tags: readonly NamedTag[],
  textOf: (node: NodeRecord) => string,
): string | undefined {
  const names = new Map(tags.map((tag) => [tag.name, textOf(tag.literal)] as const));
  const texts = [...names.values()];
  return texts.length > 1 ? `[${texts.join(', ')}]` : texts[0];
}

export function predicateLabel(text: string): string {
  const flat = text.replaceAll(/\s+/gu, ' ');
  return flat.length > PREDICATE_LABEL_MAX ? `${flat.slice(0, PREDICATE_LABEL_MAX)}…` : flat;
}

export function classRetryText(file: PredicateFile, predicate: NodeRecord): string | undefined {
  const textOf = (node: NodeRecord): string => file.sourceCode.getText(asNode(node));
  const binding = localBindingOf(file.context, predicate);
  const target = binding?.value ?? unwrapped(predicate);
  if (isCoreTransient(file, target)) return textOf(predicate);
  const decision = decisionOf(target);
  if (decision === undefined) return undefined;
  const { param, result } = decision;
  const names = retryNames(namedTags(result, param), textOf);
  if (names !== undefined) return names;
  return isClassTest(file, result, param) ? textOf(predicate) : undefined;
}
