import type { SourceCode } from '@oxlint/plugins';
import { asNode, childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

interface Edit {
  readonly range: readonly [number, number];
  readonly text: string;
}

/** Concrete suggestion: the span it replaces and the text that replaces it. */
export interface RetryOnValueFix {
  readonly range: readonly [number, number];
  readonly text: string;
}

function identifierName(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' && typeof node['name'] === 'string'
    ? node['name']
    : undefined;
}

function isCallOf(node: unknown, name: string): node is NodeRecord {
  return (
    isRecord(node) && node['type'] === 'CallExpression' && identifierName(node['callee']) === name
  );
}

/** Parts of `recover(retry(A, opts), { T: (e) => e.F })`, or undefined when the call has another shape. */
export function recoverOverRetry(node: NodeRecord):
  | {
      readonly retryCall: NodeRecord;
      readonly operand: string;
      readonly tag: string;
      readonly options: NodeRecord;
      readonly handler: NodeRecord;
    }
  | undefined {
  if (!isCallOf(node, 'recover')) return undefined;
  const [inner, handlers] = node['arguments'] as readonly NodeRecord[];
  if (!isCallOf(inner, 'retry') || !isRecord(handlers) || handlers['type'] !== 'ObjectExpression') {
    return undefined;
  }
  const [operandNode, options] = inner['arguments'] as readonly NodeRecord[];
  const operand = identifierName(operandNode);
  const properties = handlers['properties'] as readonly NodeRecord[];
  const only = properties.length === 1 ? properties[0] : undefined;
  const tag = identifierName(only?.['key']);
  const handler = only?.['value'];
  if (
    operand === undefined ||
    options === undefined ||
    tag === undefined ||
    !isRecord(handler) ||
    handler['type'] !== 'ArrowFunctionExpression'
  ) {
    return undefined;
  }
  return { retryCall: inner, operand, tag, options, handler };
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

function descendants(root: NodeRecord): readonly NodeRecord[] {
  const out: NodeRecord[] = [];
  const stack: NodeRecord[] = [...childNodes(root)];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    out.push(current);
    stack.push(...childNodes(current));
  }
  return out;
}

/** Range of the whole source lines covered by `[start, end)`, including the trailing newline. */
function wholeLines(text: string, start: number, end: number): readonly [number, number] {
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const newline = text.indexOf('\n', end);
  return [lineStart, newline === -1 ? text.length : newline + 1];
}

/**
 * Builds the suggestion for the fake-error retry pattern, or undefined when the pattern is not safe:
 * the error class must be declared in the file and used only by the one op, the op must hold exactly one
 * guarded `return fail(new T({ F: v }))`, and `retry` options must be an object literal.
 */
export function buildRetryOnValueFix(
  sourceCode: SourceCode,
  recover: NonNullable<ReturnType<typeof recoverOverRetry>>,
): RetryOnValueFix | undefined {
  const text = sourceCode.text;
  const program = programOf(recover.retryCall);
  if (program === undefined || recover.options['type'] !== 'ObjectExpression') return undefined;
  const statements = (program['body'] as readonly NodeRecord[]).map(unwrapExport);
  const classNode = statements.find(
    (statement) =>
      statement['type'] === 'ClassDeclaration' && identifierName(statement['id']) === recover.tag,
  );
  const opDeclarator = statements
    .filter((statement) => statement['type'] === 'VariableDeclaration')
    .flatMap((statement) => statement['declarations'] as readonly NodeRecord[])
    .find((declarator) => identifierName(declarator['id']) === recover.operand);
  const outerCall = opDeclarator?.['init'];
  if (classNode === undefined || !isRecord(outerCall) || outerCall['type'] !== 'CallExpression') {
    return undefined;
  }
  const typed = outerCall['callee'];
  const body = (outerCall['arguments'] as readonly NodeRecord[])[0];
  if (
    !isRecord(typed) ||
    typed['type'] !== 'CallExpression' ||
    identifierName(typed['callee']) !== 'op' ||
    !isRecord(body) ||
    body['type'] !== 'ArrowFunctionExpression' ||
    !isRecord(body['body']) ||
    body['body']['type'] !== 'BlockStatement'
  ) {
    return undefined;
  }
  const params = body['params'] as readonly NodeRecord[];
  const onlyParam = params.length === 1 ? params[0] : undefined;
  const destructured = onlyParam?.['type'] === 'ObjectPattern' ? onlyParam['properties'] : [];
  if (
    !Array.isArray(destructured) ||
    destructured.length !== 1 ||
    identifierName((destructured[0] as NodeRecord)['key']) !== 'fail'
  ) {
    return undefined;
  }
  const uses = descendants(program).filter((node) => identifierName(node) === recover.tag);
  const constructions = descendants(program).filter(
    (node) => node['type'] === 'NewExpression' && identifierName(node['callee']) === recover.tag,
  );
  if (uses.length !== 4 || constructions.length !== 1) return undefined;
  const guard = (body['body']['body'] as readonly NodeRecord[]).find(
    (statement) => statement['type'] === 'IfStatement' && statement['alternate'] === null,
  );
  const guardCall = guard?.['consequent'];
  const returned =
    isRecord(guardCall) && guardCall['type'] === 'ReturnStatement'
      ? guardCall['argument']
      : undefined;
  if (guard === undefined || !isCallOf(returned, 'fail')) return undefined;
  const constructed = (returned['arguments'] as readonly NodeRecord[])[0];
  if (constructed === undefined || constructed['type'] !== 'NewExpression') return undefined;
  const fields = (constructed['arguments'] as readonly NodeRecord[])[0];
  const field = isRecord(fields) ? (fields['properties'] as readonly NodeRecord[])[0] : undefined;
  const valueName = identifierName(field?.['value']);
  const fieldName = identifierName(field?.['key']);
  const handlerBody = recover.handler['body'];
  const read =
    isRecord(handlerBody) && handlerBody['type'] === 'MemberExpression'
      ? identifierName(handlerBody['property'])
      : undefined;
  if (valueName === undefined || fieldName === undefined || read !== fieldName) return undefined;
  const test = guard['test'];
  if (!isRecord(test)) return undefined;
  const [guardStart, guardEnd] = rangeOf(guard);
  const [recoverStart, recoverEnd] = rangeOf(parentOf(recover.retryCall) ?? recover.retryCall);
  const [paramStart, paramEnd] = rangeOf(onlyParam ?? body);
  const typedRange = rangeOf(typed);
  const [optionsStart, optionsEnd] = rangeOf(recover.options);
  const optionsText = text.slice(optionsStart, optionsEnd);
  const edits: Edit[] = [
    { range: wholeLines(text, ...rangeOf(classNode)), text: '' },
    { range: typedRange, text: 'op()' },
    { range: [paramStart, paramEnd], text: '' },
    { range: wholeLines(text, guardStart, guardEnd), text: '' },
    {
      range: [recoverStart, recoverEnd],
      text: `${text.slice(rangeOf(recover.retryCall)[0], optionsStart)}${optionsText
        .slice(0, -1)
        .trimEnd()}, retryIf: (${valueName}) => ${sourceCode.getText(asNode(test))} }${text.slice(
        optionsEnd,
        rangeOf(recover.retryCall)[1],
      )}`,
    },
  ];
  const sorted = [...edits].sort((a, b) => a.range[0] - b.range[0]);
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
