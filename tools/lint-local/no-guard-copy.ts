import type { CreateOnceRule, ESTree } from '@oxlint/plugins';
import { isRecord } from '@better-effect/kernel/guards';
import { resultOf as erasedResultOf } from './function-shape.ts';
import { isNode } from './module-state-syntax.ts';

export const SHARED_GUARDS_MODULE = '@better-effect/kernel/guards';

export const CANONICAL_GUARDS_FILE = 'packages/kernel/src/guards.ts';

export const SHARED_GUARD_NAMES: readonly string[] = Object.freeze([
  'isRecord',
  'isObjectRecord',
  'isJsonObject',
  'isList',
  'isArray',
  'isFunction',
  'isCallable',
  'messageOf',
  'errorMessage',
  'codeOf',
  'errorCode',
  'propertyOf',
]);

type FunctionNode = ESTree.Function | ESTree.ArrowFunctionExpression;

interface Judged {
  readonly node: ESTree.Node;
  readonly name: string;
}

function isFunctionNode(node: ESTree.Node | null | undefined): node is FunctionNode {
  return (
    node?.type === 'FunctionDeclaration' ||
    node?.type === 'FunctionExpression' ||
    node?.type === 'ArrowFunctionExpression'
  );
}

function conjunctsOf(node: ESTree.Node): readonly ESTree.Node[] {
  return node.type === 'LogicalExpression' && node.operator === '&&'
    ? [...conjunctsOf(node.left), ...conjunctsOf(node.right)]
    : [node];
}

function resultOf(fn: FunctionNode): ESTree.Node | undefined {
  const { body } = fn;
  if (body === null) return undefined;
  if (body.type !== 'BlockStatement') return body;
  const [only, ...rest] = body.body;
  return rest.length === 0 && only?.type === 'ReturnStatement'
    ? (only.argument ?? undefined)
    : undefined;
}

function isIdentifier(node: ESTree.Node, name: string): boolean {
  return node.type === 'Identifier' && node.name === name;
}

function comparesBoth(
  node: ESTree.Node,
  operator: string,
  test: (side: ESTree.Node) => boolean,
  other: (side: ESTree.Node) => boolean,
): boolean {
  return (
    node.type === 'BinaryExpression' &&
    node.operator === operator &&
    ((test(node.left) && other(node.right)) || (other(node.left) && test(node.right)))
  );
}

function isArrayIsArrayCall(node: ESTree.Node, param: string): boolean {
  if (node.type !== 'CallExpression' || node.arguments.length !== 1) return false;
  const { callee } = node;
  const [argument] = node.arguments;
  return (
    callee.type === 'MemberExpression' &&
    !callee.computed &&
    isIdentifier(callee.object, 'Array') &&
    isIdentifier(callee.property, 'isArray') &&
    argument !== undefined &&
    isIdentifier(argument, param)
  );
}

function recordCheckKind(
  node: ESTree.Node,
  param: string,
): 'object' | 'null' | 'notArray' | undefined {
  const isTypeof = (side: ESTree.Node): boolean =>
    side.type === 'UnaryExpression' &&
    side.operator === 'typeof' &&
    isIdentifier(side.argument, param);
  const isObjectText = (side: ESTree.Node): boolean =>
    side.type === 'Literal' && side.value === 'object';
  const isParam = (side: ESTree.Node): boolean => isIdentifier(side, param);
  const isNull = (side: ESTree.Node): boolean =>
    side.type === 'Literal' && side.value === null && !('regex' in side);
  if (comparesBoth(node, '===', isTypeof, isObjectText)) return 'object';
  if (comparesBoth(node, '!==', isParam, isNull)) return 'null';
  const negated = node.type === 'UnaryExpression' && node.operator === '!' ? node.argument : node;
  return negated !== node && isArrayIsArrayCall(negated, param) ? 'notArray' : undefined;
}

function isRecordOnly(fn: FunctionNode): boolean {
  const [param, ...rest] = fn.params;
  const result = resultOf(fn);
  if (param?.type !== 'Identifier' || rest.length > 0 || result === undefined) return false;
  const kinds = conjunctsOf(result).map((part) => recordCheckKind(part, param.name));
  return kinds.includes('object') && kinds.includes('null') && !kinds.includes(undefined);
}

function boundName(fn: FunctionNode): Judged | undefined {
  if (fn.type === 'FunctionDeclaration') {
    return fn.id === null ? undefined : { node: fn.id, name: fn.id.name };
  }
  const holder = fn.parent;
  if (
    holder.type === 'VariableDeclarator' &&
    holder.init === fn &&
    holder.id.type === 'Identifier'
  ) {
    return { node: holder.id, name: holder.id.name };
  }
  return undefined;
}

function takesUnknown(fn: FunctionNode): boolean {
  const [first] = fn.params;
  if (first === undefined) return false;
  const param = first.type === 'AssignmentPattern' ? first.left : first;
  if (param.type !== 'Identifier') return false;
  const annotation = param.typeAnnotation;
  return !annotation || annotation.typeAnnotation.type === 'TSUnknownKeyword';
}

function isSharedFunction(node: ESTree.Node | null | undefined): boolean {
  if (!isFunctionNode(node)) return false;
  const bound = boundName(node);
  return bound !== undefined && SHARED_GUARD_NAMES.includes(bound.name);
}

function isInsideSharedFunction(node: ESTree.Node): boolean {
  for (let current = node.parent; current !== null; current = current.parent) {
    if (isSharedFunction(current)) return true;
  }
  return false;
}

function isMessageOf(node: ESTree.Node, subject: string): boolean {
  return (
    node.type === 'MemberExpression' &&
    !node.computed &&
    isIdentifier(node.object, subject) &&
    isIdentifier(node.property, 'message')
  );
}

function isStringOf(node: ESTree.Node, subject: string): boolean {
  if (node.type !== 'CallExpression' || node.arguments.length !== 1) return false;
  const [argument] = node.arguments;
  return (
    isIdentifier(node.callee, 'String') && argument !== undefined && isIdentifier(argument, subject)
  );
}

function errorSubject(test: ESTree.Node): string | undefined {
  return test.type === 'BinaryExpression' &&
    test.operator === 'instanceof' &&
    test.left.type === 'Identifier' &&
    isIdentifier(test.right, 'Error')
    ? test.left.name
    : undefined;
}

function isErrorMessageTernary(node: ESTree.ConditionalExpression): boolean {
  const subject = errorSubject(node.test);
  return (
    subject !== undefined &&
    isMessageOf(node.consequent, subject) &&
    isStringOf(node.alternate, subject)
  );
}

function copyMessageOf(
  fn: FunctionNode,
  { name }: Judged,
): 'sharedName' | 'recordShape' | undefined {
  if (SHARED_GUARD_NAMES.includes(name) && takesUnknown(fn)) return 'sharedName';
  return isRecordOnly(fn) ? 'recordShape' : undefined;
}

export function isGuardCopy(node: ESTree.Node): boolean {
  if (!isFunctionNode(node)) return false;
  const bound = boundName(node);
  if (bound !== undefined && copyMessageOf(node, bound) !== undefined) return true;
  const whole = isRecord(node) ? erasedResultOf(node) : undefined;
  return (
    isNode(whole) &&
    whole.type === 'ConditionalExpression' &&
    isErrorMessageTernary(whole) &&
    !isSharedFunction(node)
  );
}

export const noGuardCopy: CreateOnceRule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow local copies of the shared guards in @better-effect/kernel/guards',
    },
    schema: [],
    messages: {
      sharedName: `"{{name}}" copies a shared guard: import it from ${SHARED_GUARDS_MODULE}`,
      recordShape: `This function copies isRecord: import it from ${SHARED_GUARDS_MODULE}`,
      errorMessageShape: `This expression copies errorMessage: import it from ${SHARED_GUARDS_MODULE}`,
    },
  },
  createOnce(context) {
    function judge(fn: FunctionNode): void {
      const bound = boundName(fn);
      if (bound === undefined) return;
      const messageId = copyMessageOf(fn, bound);
      if (messageId === undefined) return;
      context.report({ node: bound.node, messageId, data: { name: bound.name } });
    }
    return {
      before(): boolean {
        const file = context.filename.replaceAll('\\', '/');
        return !(file === CANONICAL_GUARDS_FILE || file.endsWith(`/${CANONICAL_GUARDS_FILE}`));
      },
      FunctionDeclaration: judge,
      VariableDeclarator(node): void {
        if (isFunctionNode(node.init)) judge(node.init);
      },
      ConditionalExpression(node): void {
        if (isErrorMessageTernary(node) && !isInsideSharedFunction(node)) {
          context.report({ node, messageId: 'errorMessageShape' });
        }
      },
    };
  },
};
