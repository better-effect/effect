import type { SourceCode } from '@oxlint/plugins';
import { isEmitted } from '../../kit/emitted-names.ts';
import {
  asNode,
  descendantNodes,
  identifierName,
  isMemberPropertyName,
  isNode,
  isPlainPropertyKey,
  isRecord,
  nodesOf,
  parentOf,
  rangeOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { withOpName } from '../../kit/op-naming.ts';
import { listOf } from '../../kit/node-guards.ts';
import { separateWords } from '../../kit/separate-words.ts';

interface Edit {
  readonly range: readonly [number, number];
  readonly text: string;
}

export interface RetryOnValueFix {
  readonly range: readonly [number, number];
  readonly text: string;
}

function isCallOf(node: unknown, name: string): node is NodeRecord {
  return (
    isRecord(node) && node['type'] === 'CallExpression' && identifierName(node['callee']) === name
  );
}

function isEmittedCallOf(node: unknown, name: string): node is NodeRecord {
  return (
    isRecord(node) &&
    node['type'] === 'CallExpression' &&
    isEmitted(identifierName(node['callee']), name)
  );
}

function isRetryAll(property: NodeRecord): boolean {
  const value = property['value'];
  return (
    identifierName(property['key']) === 'retryOnError' &&
    isRecord(value) &&
    value['type'] === 'ArrowFunctionExpression' &&
    listOf(value['params']).length === 0 &&
    isRecord(value['body']) &&
    value['body']['type'] === 'Literal' &&
    value['body']['value'] === true
  );
}

interface RecoverOverRetry {
  readonly retryCall: NodeRecord;
  readonly operand: string;
  readonly tag: string;
  readonly options: NodeRecord;
  readonly handler: NodeRecord;
}

function soleHandler(
  handlers: NodeRecord,
): { readonly tag: string; readonly handler: NodeRecord } | undefined {
  const properties = nodesOf(handlers['properties']);
  const only = properties.length === 1 ? properties[0] : undefined;
  const tag = identifierName(only?.['key']);
  const handler = only?.['value'];
  if (tag === undefined || !isRecord(handler) || handler['type'] !== 'ArrowFunctionExpression') {
    return undefined;
  }
  return { tag, handler };
}

export function recoverOverRetry(node: NodeRecord): RecoverOverRetry | undefined {
  if (!isEmittedCallOf(node, 'recover')) return undefined;
  const [inner, handlers] = nodesOf(node['arguments']);
  if (
    !isEmittedCallOf(inner, 'retry') ||
    !isRecord(handlers) ||
    handlers['type'] !== 'ObjectExpression'
  ) {
    return undefined;
  }
  const [operandNode, options] = nodesOf(inner['arguments']);
  const operand = identifierName(operandNode);
  const sole = soleHandler(handlers);
  if (operand === undefined || options === undefined || sole === undefined) return undefined;
  return { retryCall: inner, operand, tag: sole.tag, options, handler: sole.handler };
}

function programOf(node: NodeRecord): NodeRecord | undefined {
  let current: NodeRecord | undefined = node;
  while (current !== undefined && current['type'] !== 'Program') current = parentOf(current);
  return current;
}

function unwrapExport(statement: NodeRecord): NodeRecord {
  const declaration = statement['declaration'];
  return statement['type'] === 'ExportNamedDeclaration' && isRecord(declaration)
    ? declaration
    : statement;
}

function isExportedDeclaration(statement: NodeRecord): boolean {
  return (
    statement['type'] === 'ExportNamedDeclaration' ||
    statement['type'] === 'ExportDefaultDeclaration'
  );
}

type UseRole = 'declaration' | 'guarded-new' | 'handler-key' | 'type';

function roleOf(
  use: NodeRecord,
  classNode: NodeRecord | undefined,
  constructed: NodeRecord,
  handlerKey: unknown,
): UseRole | undefined {
  const parent = parentOf(use);
  if (use === classNode?.['id']) return 'declaration';
  if (use === constructed['callee']) return 'guarded-new';
  if (use === handlerKey) return 'handler-key';
  if (parent?.['type'] === 'TSTypeReference' && parent['typeName'] === use) return 'type';
  return undefined;
}

function wholeLines(text: string, start: number, end: number): readonly [number, number] {
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const newline = text.indexOf('\n', end);
  return [lineStart, newline === -1 ? text.length : newline + 1];
}

interface UseScope {
  readonly classNode: NodeRecord | undefined;
  readonly constructed: NodeRecord;
  readonly handlerKey: unknown;
  readonly removedSpec: readonly [number, number];
}

type UseVerdict = 'unsafe' | 'kept' | 'covered';

function isOutside(use: NodeRecord, removedSpec: readonly [number, number]): boolean {
  const [start, end] = rangeOf(use);
  return start < removedSpec[0] || end > removedSpec[1];
}

function useVerdict(use: NodeRecord, scope: UseScope): UseVerdict {
  const parent = parentOf(use);
  if (isMemberPropertyName(use, parent)) return 'covered';
  const isPropertyKey = isPlainPropertyKey(use, parent);
  if (isPropertyKey && use !== scope.handlerKey) return 'unsafe';
  const role = roleOf(use, scope.classNode, scope.constructed, scope.handlerKey);
  if (role === undefined && !isPropertyKey) return 'unsafe';
  return role === 'type' && isOutside(use, scope.removedSpec) ? 'kept' : 'covered';
}

function classifyUses(
  program: NodeRecord,
  recover: RecoverOverRetry,
  classNode: NodeRecord | undefined,
  constructed: NodeRecord,
  removedSpec: readonly [number, number],
): { readonly remaining: boolean } | undefined {
  const scope: UseScope = {
    classNode,
    constructed,
    handlerKey: parentOf(recover.handler)?.['key'],
    removedSpec,
  };
  let remaining = false;
  for (const use of descendantNodes(program)) {
    if (identifierName(use) !== recover.tag) continue;
    const verdict = useVerdict(use, scope);
    if (verdict === 'unsafe') return undefined;
    if (verdict === 'kept') remaining = true;
  }
  return { remaining };
}

interface OpPattern {
  readonly classNode: NodeRecord | undefined;
  readonly outerCall: NodeRecord;
  readonly typed: NodeRecord;
  readonly param: NodeRecord;
  readonly block: NodeRecord;
  readonly guard: NodeRecord;
  readonly constructed: NodeRecord;
  readonly test: NodeRecord;
}

function opSiteOf(
  program: NodeRecord,
  recover: RecoverOverRetry,
): Pick<OpPattern, 'classNode' | 'outerCall'> | undefined {
  const topLevel = nodesOf(program['body']);
  const statements = topLevel.map(unwrapExport);
  const classNode = statements.find(
    (statement) =>
      statement['type'] === 'ClassDeclaration' && identifierName(statement['id']) === recover.tag,
  );
  const opDeclarator = statements
    .filter((statement) => statement['type'] === 'VariableDeclaration')
    .flatMap((statement) => nodesOf(statement['declarations']))
    .find((declarator) => identifierName(declarator['id']) === recover.operand);
  const outerCall = opDeclarator?.['init'];
  if (!isRecord(outerCall) || outerCall['type'] !== 'CallExpression') return undefined;
  const exported =
    classNode !== undefined &&
    isExportedDeclaration(topLevel[statements.indexOf(classNode)] ?? classNode);
  return exported ? undefined : { classNode, outerCall };
}

function failParameter(body: NodeRecord): NodeRecord | undefined {
  const params = nodesOf(body['params']);
  const onlyParam = params.length === 1 ? params[0] : undefined;
  const destructured = listOf(
    onlyParam?.['type'] === 'ObjectPattern' ? onlyParam['properties'] : undefined,
  );
  if (destructured.length !== 1) return undefined;
  const first = destructured[0];
  return isNode(first) && identifierName(first['key']) === 'fail' ? onlyParam : undefined;
}

function opPartsOf(
  outerCall: NodeRecord,
): Pick<OpPattern, 'typed' | 'param' | 'block'> | undefined {
  const typed = outerCall['callee'];
  const body = nodesOf(outerCall['arguments'])[0];
  if (!isRecord(typed) || typed['type'] !== 'CallExpression') return undefined;
  if (!isEmitted(identifierName(typed['callee']), 'op')) return undefined;
  if (!isRecord(body) || body['type'] !== 'ArrowFunctionExpression') return undefined;
  const block = body['body'];
  const param = failParameter(body);
  if (!isRecord(block) || block['type'] !== 'BlockStatement' || param === undefined) {
    return undefined;
  }
  return { typed, param, block };
}

function guardOf(block: NodeRecord): Pick<OpPattern, 'guard' | 'constructed' | 'test'> | undefined {
  const guard = nodesOf(block['body']).find(
    (statement) => statement['type'] === 'IfStatement' && statement['alternate'] === null,
  );
  const guardCall = guard?.['consequent'];
  const returned =
    isRecord(guardCall) && guardCall['type'] === 'ReturnStatement'
      ? guardCall['argument']
      : undefined;
  if (guard === undefined || !isCallOf(returned, 'fail')) return undefined;
  const constructed = nodesOf(returned['arguments'])[0];
  const test = guard['test'];
  if (constructed?.['type'] !== 'NewExpression' || !isRecord(test)) {
    return undefined;
  }
  return { guard, constructed, test };
}

function opPatternOf(program: NodeRecord, recover: RecoverOverRetry): OpPattern | undefined {
  const site = opSiteOf(program, recover);
  const parts = site === undefined ? undefined : opPartsOf(site.outerCall);
  const guard = parts === undefined ? undefined : guardOf(parts.block);
  if (site === undefined || parts === undefined || guard === undefined) return undefined;
  return { ...site, ...parts, ...guard };
}

function carriedValueName(constructed: NodeRecord, handler: NodeRecord): string | undefined {
  const fields = nodesOf(constructed['arguments'])[0];
  const field = isRecord(fields) ? nodesOf(fields['properties'])[0] : undefined;
  const fieldName = identifierName(field?.['key']);
  const handlerBody = handler['body'];
  const read =
    isRecord(handlerBody) && handlerBody['type'] === 'MemberExpression'
      ? identifierName(handlerBody['property'])
      : undefined;
  if (fieldName === undefined || read !== fieldName) return undefined;
  return identifierName(field?.['value']);
}

function rewrittenOpText(text: string, pattern: OpPattern, operand: string): string | undefined {
  const [guardStart, guardEnd] = rangeOf(pattern.guard);
  const [paramStart, paramEnd] = rangeOf(pattern.param);
  const [, typedEnd] = rangeOf(pattern.typed);
  const [guardLineStart, guardLineEnd] = wholeLines(text, guardStart, guardEnd);
  if (guardLineStart < paramEnd) return undefined;
  const opEnd = rangeOf(pattern.outerCall)[1];
  return withOpName(
    `${identifierName(pattern.typed['callee']) ?? 'op'}()${text.slice(typedEnd, paramStart)}${text.slice(paramEnd, guardLineStart)}${text.slice(guardLineEnd, opEnd)}`,
    operand,
  );
}

function retryEdit(
  sourceCode: SourceCode,
  recover: RecoverOverRetry,
  valueName: string,
  test: NodeRecord,
): Edit {
  const text = sourceCode.text;
  const [recoverStart, recoverEnd] = rangeOf(parentOf(recover.retryCall) ?? recover.retryCall);
  const [optionsStart, optionsEnd] = rangeOf(recover.options);
  const [retryStart, retryEnd] = rangeOf(recover.retryCall);
  const keptOptions = nodesOf(recover.options['properties'])
    .filter((property) => !isRetryAll(property))
    .map((property) => text.slice(...rangeOf(property)));
  const entries = [
    ...keptOptions,
    `retryIf: (${valueName}) => ${sourceCode.getText(asNode(test))}`,
  ];
  return {
    range: [recoverStart, recoverEnd],
    text: `${text.slice(retryStart, optionsStart)}{ ${entries.join(', ')} }${text.slice(optionsEnd, retryEnd)}`,
  };
}

function mergeEdits(text: string, edits: readonly Edit[]): RetryOnValueFix | undefined {
  const sorted = separateWords(text, edits).toSorted(
    (leftEdit, rightEdit) => leftEdit.range[0] - rightEdit.range[0],
  );
  const start = sorted[0]?.range[0] ?? 0;
  const end = Math.max(...sorted.map((edit) => edit.range[1]));
  let cursor = start;
  let out = '';
  for (const edit of sorted) {
    if (edit.range[0] < cursor) return undefined;
    out += text.slice(cursor, edit.range[0]) + edit.text;
    cursor = edit.range[1];
  }
  return { range: [start, end], text: out };
}

export function buildRetryOnValueFix(
  sourceCode: SourceCode,
  recover: RecoverOverRetry,
): RetryOnValueFix | undefined {
  const text = sourceCode.text;
  const program = programOf(recover.retryCall);
  if (program === undefined || recover.options['type'] !== 'ObjectExpression') return undefined;
  const pattern = opPatternOf(program, recover);
  if (pattern === undefined) return undefined;
  const { classNode, constructed } = pattern;
  const classified = classifyUses(program, recover, classNode, constructed, rangeOf(pattern.typed));
  const valueName = carriedValueName(constructed, recover.handler);
  if (classified === undefined || valueName === undefined) return undefined;
  const opText = rewrittenOpText(text, pattern, recover.operand);
  if (opText === undefined) return undefined;
  const classRemoval: readonly Edit[] =
    classified.remaining || classNode === undefined
      ? []
      : [{ range: wholeLines(text, ...rangeOf(classNode)), text: '' }];
  return mergeEdits(text, [
    ...classRemoval,
    { range: rangeOf(pattern.outerCall), text: opText },
    retryEdit(sourceCode, recover, valueName, pattern.test),
  ]);
}
