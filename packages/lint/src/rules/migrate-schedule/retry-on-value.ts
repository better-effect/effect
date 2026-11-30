import type { SourceCode } from '@oxlint/plugins';
import { isEmitted } from '../../kit/emitted-names.ts';
import { asNode, childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { withOpName } from '../../kit/op-naming.ts';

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

/** Like `isCallOf` for a better-effect export a fixer wrote, under its alias when the file declares the name itself. */
function isEmittedCallOf(node: unknown, name: string): node is NodeRecord {
  return (
    isRecord(node) &&
    node['type'] === 'CallExpression' &&
    isEmitted(identifierName(node['callee']), name)
  );
}

/** True for the property `retryOnError: () => true` that the migration writes: it filters nothing, so it goes. */
function isRetryAll(property: NodeRecord): boolean {
  const value = property['value'];
  return (
    identifierName(property['key']) === 'retryOnError' &&
    isRecord(value) &&
    value['type'] === 'ArrowFunctionExpression' &&
    (value['params'] as readonly unknown[]).length === 0 &&
    isRecord(value['body']) &&
    value['body']['type'] === 'Literal' &&
    value['body']['value'] === true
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
  if (!isEmittedCallOf(node, 'recover')) return undefined;
  const [inner, handlers] = node['arguments'] as readonly NodeRecord[];
  if (
    !isEmittedCallOf(inner, 'retry') ||
    !isRecord(handlers) ||
    handlers['type'] !== 'ObjectExpression'
  ) {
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

/** True when the statement declares or re-exports its class for other modules. */
function isExportedDeclaration(statement: NodeRecord): boolean {
  return (
    statement['type'] === 'ExportNamedDeclaration' ||
    statement['type'] === 'ExportDefaultDeclaration'
  );
}

type UseRole = 'declaration' | 'guarded-new' | 'handler-key' | 'type';

/** Role of one identifier use of the error class, or undefined for a use the rewrite cannot account for. */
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
 * Classifies every use of the error class by role. The rewrite removes the declaration (when nothing else
 * refers to the class), the type argument of `op<...>`, the guarded `new` and the `recover` handler key; any
 * other value use, a second construction or an export makes the rewrite unsafe (undefined). Type references
 * outside the removed `op<...>` spec stay valid, so the class is kept (`remaining`).
 */
function classifyUses(
  program: NodeRecord,
  recover: NonNullable<ReturnType<typeof recoverOverRetry>>,
  classNode: NodeRecord | undefined,
  constructed: NodeRecord,
  removedSpec: readonly [number, number],
): { readonly remaining: boolean } | undefined {
  const handlerKey = parentOf(recover.handler)?.['key'];
  let remaining = false;
  for (const use of descendants(program)) {
    if (identifierName(use) !== recover.tag) continue;
    const parent = parentOf(use);
    // `x.Retryable` names a property, not the class.
    if (
      parent?.['type'] === 'MemberExpression' &&
      parent['property'] === use &&
      parent['computed'] !== true
    ) {
      continue;
    }
    const isPropertyKey =
      parent?.['type'] === 'Property' && parent['key'] === use && parent['computed'] !== true;
    if (isPropertyKey && use !== handlerKey) return undefined;
    const role = roleOf(use, classNode, constructed, handlerKey);
    if (role === undefined && !isPropertyKey) return undefined;
    if (role === 'type') {
      const [start, end] = rangeOf(use);
      if (start < removedSpec[0] || end > removedSpec[1]) remaining = true;
    }
  }
  return { remaining };
}

/**
 * Builds the suggestion for the fake-error retry pattern, or undefined when the pattern is not safe:
 * the error class (when declared in the file) must be used only by the one op, the op must hold exactly one
 * guarded `return fail(new T({ F: v }))`, and `retry` options must be an object literal.
 */
export function buildRetryOnValueFix(
  sourceCode: SourceCode,
  recover: NonNullable<ReturnType<typeof recoverOverRetry>>,
): RetryOnValueFix | undefined {
  const text = sourceCode.text;
  const program = programOf(recover.retryCall);
  if (program === undefined || recover.options['type'] !== 'ObjectExpression') return undefined;
  const topLevel = program['body'] as readonly NodeRecord[];
  const statements = topLevel.map(unwrapExport);
  const classNode = statements.find(
    (statement) =>
      statement['type'] === 'ClassDeclaration' && identifierName(statement['id']) === recover.tag,
  );
  const opDeclarator = statements
    .filter((statement) => statement['type'] === 'VariableDeclaration')
    .flatMap((statement) => statement['declarations'] as readonly NodeRecord[])
    .find((declarator) => identifierName(declarator['id']) === recover.operand);
  const outerCall = opDeclarator?.['init'];
  if (!isRecord(outerCall) || outerCall['type'] !== 'CallExpression') {
    return undefined;
  }
  if (
    classNode !== undefined &&
    isExportedDeclaration(topLevel[statements.indexOf(classNode)] ?? classNode)
  ) {
    return undefined;
  }
  const typed = outerCall['callee'];
  const body = (outerCall['arguments'] as readonly NodeRecord[])[0];
  if (
    !isRecord(typed) ||
    typed['type'] !== 'CallExpression' ||
    !isEmitted(identifierName(typed['callee']), 'op') ||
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
  const classified = classifyUses(program, recover, classNode, constructed, rangeOf(typed));
  if (classified === undefined) return undefined;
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
  const [, typedEnd] = rangeOf(typed);
  const [guardLineStart, guardLineEnd] = wholeLines(text, guardStart, guardEnd);
  // A guard that shares its line with the parameter cannot be cut as whole lines.
  if (guardLineStart < paramEnd) return undefined;
  const opRange = rangeOf(outerCall);
  // SP-15: the rewritten op body is named after the const that holds it.
  const opText = withOpName(
    `${identifierName(typed['callee']) ?? 'op'}()${text.slice(typedEnd, paramStart)}${text.slice(paramEnd, guardLineStart)}${text.slice(guardLineEnd, opRange[1])}`,
    recover.operand,
  );
  const [optionsStart, optionsEnd] = rangeOf(recover.options);
  const keptOptions = (recover.options['properties'] as readonly NodeRecord[])
    .filter((property) => !isRetryAll(property))
    .map((property) => text.slice(...rangeOf(property)));
  const edits: Edit[] = [
    ...(classified.remaining || classNode === undefined
      ? []
      : [{ range: wholeLines(text, ...rangeOf(classNode)), text: '' }]),
    { range: opRange, text: opText },
    {
      range: [recoverStart, recoverEnd],
      text: `${text.slice(rangeOf(recover.retryCall)[0], optionsStart)}{ ${[
        ...keptOptions,
        `retryIf: (${valueName}) => ${sourceCode.getText(asNode(test))}`,
      ].join(', ')} }${text.slice(optionsEnd, rangeOf(recover.retryCall)[1])}`,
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
