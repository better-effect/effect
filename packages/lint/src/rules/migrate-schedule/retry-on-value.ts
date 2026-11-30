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

/** Parts of `recover(retry(A, opts), { T: (e) => e.F })`. */
interface RecoverOverRetry {
  readonly retryCall: NodeRecord;
  readonly operand: string;
  readonly tag: string;
  readonly options: NodeRecord;
  readonly handler: NodeRecord;
}

/** The tag and arrow handler of a handlers object with exactly one entry; undefined otherwise. */
function soleHandler(
  handlers: NodeRecord,
): { readonly tag: string; readonly handler: NodeRecord } | undefined {
  const properties = handlers['properties'] as readonly NodeRecord[];
  const only = properties.length === 1 ? properties[0] : undefined;
  const tag = identifierName(only?.['key']);
  const handler = only?.['value'];
  if (tag === undefined || !isRecord(handler) || handler['type'] !== 'ArrowFunctionExpression') {
    return undefined;
  }
  return { tag, handler };
}

/** Parts of `recover(retry(A, opts), { T: (e) => e.F })`, or undefined when the call has another shape. */
export function recoverOverRetry(node: NodeRecord): RecoverOverRetry | undefined {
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

/** What the rewrite removes or keeps, for telling the uses of the error class apart. */
interface UseScope {
  readonly classNode: NodeRecord | undefined;
  readonly constructed: NodeRecord;
  readonly handlerKey: unknown;
  readonly removedSpec: readonly [number, number];
}

/** How one identifier with the class name fares: `unsafe` blocks the rewrite, `kept` keeps the class, `covered` is fine. */
type UseVerdict = 'unsafe' | 'kept' | 'covered';

/** True for the name of a non-computed member access (`x.Retryable` names a property, not the class). */
function isMemberName(use: NodeRecord, parent: NodeRecord | undefined): boolean {
  return (
    parent?.['type'] === 'MemberExpression' &&
    parent['property'] === use &&
    parent['computed'] !== true
  );
}

/** True for a non-computed object key. */
function isObjectKey(use: NodeRecord, parent: NodeRecord | undefined): boolean {
  return parent?.['type'] === 'Property' && parent['key'] === use && parent['computed'] !== true;
}

/** True when a use lies outside the removed `op<...>` spec. */
function isOutside(use: NodeRecord, removedSpec: readonly [number, number]): boolean {
  const [start, end] = rangeOf(use);
  return start < removedSpec[0] || end > removedSpec[1];
}

function useVerdict(use: NodeRecord, scope: UseScope): UseVerdict {
  const parent = parentOf(use);
  if (isMemberName(use, parent)) return 'covered';
  const isPropertyKey = isObjectKey(use, parent);
  if (isPropertyKey && use !== scope.handlerKey) return 'unsafe';
  const role = roleOf(use, scope.classNode, scope.constructed, scope.handlerKey);
  if (role === undefined && !isPropertyKey) return 'unsafe';
  return role === 'type' && isOutside(use, scope.removedSpec) ? 'kept' : 'covered';
}

/**
 * Classifies every use of the error class by role. The rewrite removes the declaration (when nothing else
 * refers to the class), the type argument of `op<...>`, the guarded `new` and the `recover` handler key; any
 * other value use, a second construction or an export makes the rewrite unsafe (undefined). Type references
 * outside the removed `op<...>` spec stay valid, so the class is kept (`remaining`).
 */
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
  for (const use of descendants(program)) {
    if (identifierName(use) !== recover.tag) continue;
    const verdict = useVerdict(use, scope);
    if (verdict === 'unsafe') return undefined;
    if (verdict === 'kept') remaining = true;
  }
  return { remaining };
}

/** The pattern's op: its top-level class and the call that builds it, the `op<...>()` callee, body and guard. */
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

/** The top-level error class (unexported) and the call that initialises the op const; undefined otherwise. */
function opSiteOf(
  program: NodeRecord,
  recover: RecoverOverRetry,
): Pick<OpPattern, 'classNode' | 'outerCall'> | undefined {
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
  if (!isRecord(outerCall) || outerCall['type'] !== 'CallExpression') return undefined;
  const exported =
    classNode !== undefined &&
    isExportedDeclaration(topLevel[statements.indexOf(classNode)] ?? classNode);
  return exported ? undefined : { classNode, outerCall };
}

/** The `{ fail }` parameter when it is the only parameter of the op body; undefined otherwise. */
function failParameter(body: NodeRecord): NodeRecord | undefined {
  const params = body['params'] as readonly NodeRecord[];
  const onlyParam = params.length === 1 ? params[0] : undefined;
  const destructured = onlyParam?.['type'] === 'ObjectPattern' ? onlyParam['properties'] : [];
  if (!Array.isArray(destructured) || destructured.length !== 1) return undefined;
  return identifierName((destructured[0] as NodeRecord)['key']) === 'fail' ? onlyParam : undefined;
}

/** The `op<...>()` callee, `{ fail }` parameter and block body of `op<...>()(async ({ fail }) => { ... })`. */
function opPartsOf(
  outerCall: NodeRecord,
): Pick<OpPattern, 'typed' | 'param' | 'block'> | undefined {
  const typed = outerCall['callee'];
  const body = (outerCall['arguments'] as readonly NodeRecord[])[0];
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

/** The first `if (test) return fail(new T(...))` without an else, with its `new` and test. */
function guardOf(block: NodeRecord): Pick<OpPattern, 'guard' | 'constructed' | 'test'> | undefined {
  const guard = (block['body'] as readonly NodeRecord[]).find(
    (statement) => statement['type'] === 'IfStatement' && statement['alternate'] === null,
  );
  const guardCall = guard?.['consequent'];
  const returned =
    isRecord(guardCall) && guardCall['type'] === 'ReturnStatement'
      ? guardCall['argument']
      : undefined;
  if (guard === undefined || !isCallOf(returned, 'fail')) return undefined;
  const constructed = (returned['arguments'] as readonly NodeRecord[])[0];
  const test = guard['test'];
  if (constructed === undefined || constructed['type'] !== 'NewExpression' || !isRecord(test)) {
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

/** Name of the value the fake error carries in its one field, when the handler reads that same field back. */
function carriedValueName(constructed: NodeRecord, handler: NodeRecord): string | undefined {
  const fields = (constructed['arguments'] as readonly NodeRecord[])[0];
  const field = isRecord(fields) ? (fields['properties'] as readonly NodeRecord[])[0] : undefined;
  const fieldName = identifierName(field?.['key']);
  const handlerBody = handler['body'];
  const read =
    isRecord(handlerBody) && handlerBody['type'] === 'MemberExpression'
      ? identifierName(handlerBody['property'])
      : undefined;
  if (fieldName === undefined || read !== fieldName) return undefined;
  return identifierName(field?.['value']);
}

/** Text of the op without its `{ fail }` parameter, error spec and guard; undefined when the guard shares the parameter's line. */
function rewrittenOpText(text: string, pattern: OpPattern, operand: string): string | undefined {
  const [guardStart, guardEnd] = rangeOf(pattern.guard);
  const [paramStart, paramEnd] = rangeOf(pattern.param);
  const [, typedEnd] = rangeOf(pattern.typed);
  const [guardLineStart, guardLineEnd] = wholeLines(text, guardStart, guardEnd);
  // A guard that shares its line with the parameter cannot be cut as whole lines.
  if (guardLineStart < paramEnd) return undefined;
  const opEnd = rangeOf(pattern.outerCall)[1];
  // SP-15: the rewritten op body is named after the const that holds it.
  return withOpName(
    `${identifierName(pattern.typed['callee']) ?? 'op'}()${text.slice(typedEnd, paramStart)}${text.slice(paramEnd, guardLineStart)}${text.slice(guardLineEnd, opEnd)}`,
    operand,
  );
}

/** Edit that replaces `recover(retry(A, opts), ...)` with `retry(A, opts + retryIf)` without the catch-all filter. */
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
  const keptOptions = (recover.options['properties'] as readonly NodeRecord[])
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

/** One replacement covering every edit, or undefined when two edits overlap. */
function mergeEdits(text: string, edits: readonly Edit[]): RetryOnValueFix | undefined {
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

/**
 * Builds the suggestion for the fake-error retry pattern, or undefined when the pattern is not safe:
 * the error class (when declared in the file) must be used only by the one op, the op must hold exactly one
 * guarded `return fail(new T({ F: v }))`, and `retry` options must be an object literal.
 */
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
